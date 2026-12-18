import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import JSZip from 'jszip';
import './menu-importer.css';

const MAX_ROWS = 100;
const MAX_IMAGES = 100;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_WORKBOOK_BYTES = 10 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ARCHIVE_UNPACKED_BYTES = 100 * 1024 * 1024;
const imageTypes = {
 jpg: 'image/jpeg',
 jpeg: 'image/jpeg',
 png: 'image/png',
 webp: 'image/webp',
};

function normalized(value) {
 return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function slug(value) {
 return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function basename(value) {
 return String(value || '').split(/[\\/]/).pop() || '';
}

function cellText(value) {
 if (value == null) return '';
 if (typeof value === 'object') {
  if (Array.isArray(value.richText)) return value.richText.map((part) => part.text || '').join('');
  if (value.text != null) return String(value.text);
  if (value.result != null) return String(value.result);
  if (value.hyperlink != null) return String(value.text || value.hyperlink);
 }
 return String(value);
}

function parseCsv(text) {
 const records = [];
 let record = [];
 let field = '';
 let quoted = false;
 const input = text.replace(/^\uFEFF/, '');

 for (let index = 0; index < input.length; index += 1) {
  const character = input[index];
  if (quoted) {
   if (character === '"' && input[index + 1] === '"') {
    field += '"';
    index += 1;
   } else if (character === '"') {
    quoted = false;
   } else {
    field += character;
   }
  } else if (character === '"' && field === '') {
   quoted = true;
  } else if (character === ',') {
   record.push(field);
   field = '';
  } else if (character === '\n' || character === '\r') {
   if (character === '\r' && input[index + 1] === '\n') index += 1;
   record.push(field);
   if (record.some((value) => String(value).trim())) records.push(record);
   record = [];
   field = '';
  } else {
   field += character;
  }
 }

 if (quoted) throw new Error('CSV contains an unclosed quoted field.');
 record.push(field);
 if (record.some((value) => String(value).trim())) records.push(record);
 return records;
}

function normalizeHeader(value) {
 return normalized(value).replace(/[^a-z0-9]/g, '');
}

function rowsFromRecords(records) {
 if (records.length < 2) throw new Error('The spreadsheet must contain a header row and at least one menu item.');
 const headers = records[0].map(normalizeHeader);
 const findHeader = (...names) => headers.findIndex((header) => names.includes(header));
 const columns = {
  image: findHeader('image', 'imagefile', 'imagefilename', 'photo', 'photofilename'),
  name: findHeader('name', 'item', 'itemname', 'product', 'productname'),
  category: findHeader('category', 'categoryname', 'foodcategory'),
  price: findHeader('price', 'amount', 'itemprice'),
  description: findHeader('shortdescription', 'description', 'itemdescription', 'details'),
 };
 const missingHeaders = ['name', 'category', 'price']
  .filter((key) => columns[key] < 0);
 if (missingHeaders.length) {
  throw new Error(`Missing required column${missingHeaders.length > 1 ? 's' : ''}: ${missingHeaders.join(', ')}.`);
 }

 const rows = records.slice(1).map((record) => ({
  imageRef: columns.image >= 0 ? cellText(record[columns.image]).trim() : '',
  name: cellText(record[columns.name]).trim(),
  category: cellText(record[columns.category]).trim(),
  price: cellText(record[columns.price]).replace(/[₹,\s]/g, '').trim(),
  description: cellText(record[columns.description]).trim(),
 }));
 if (rows.length > MAX_ROWS) throw new Error(`A single import can contain at most ${MAX_ROWS} rows.`);
 return rows;
}

function xmlDocument(text, label) {
 const document = new DOMParser().parseFromString(text, 'application/xml');
 if (document.getElementsByTagName('parsererror').length) {
  throw new Error(`The ${label} XML is invalid.`);
 }
 return document;
}

function xmlText(node) {
 return Array.from(node.getElementsByTagNameNS('*', 't')).map((part) => part.textContent || '').join('');
}

function columnIndex(reference) {
 const letters = String(reference || '').match(/^[A-Z]+/i)?.[0]?.toUpperCase();
 if (!letters) return -1;
 let index = 0;
 for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
 return index - 1;
}

async function readXlsx(file) {
 if (file.size > MAX_WORKBOOK_BYTES) throw new Error('Excel workbooks must be 10 MB or smaller.');
 const archive = await JSZip.loadAsync(file);
 const entries = Object.values(archive.files).filter((entry) => !entry.dir);
 let unpackedSize = 0;
 for (const entry of entries) {
  unpackedSize += Number(entry._data?.uncompressedSize || 0);
  if (unpackedSize > MAX_ARCHIVE_UNPACKED_BYTES) {
   throw new Error('The workbook expands beyond the 100 MB safety limit.');
  }
 }

 const workbookXml = archive.file('xl/workbook.xml');
 const relationshipsXml = archive.file('xl/_rels/workbook.xml.rels');
 if (!workbookXml || !relationshipsXml) throw new Error('This is not a supported .xlsx workbook.');
 const workbook = xmlDocument(await workbookXml.async('text'), 'workbook');
 const relationships = xmlDocument(await relationshipsXml.async('text'), 'workbook relationships');
 const firstSheet = workbook.getElementsByTagNameNS('*', 'sheet')[0];
 if (!firstSheet) throw new Error('The Excel workbook does not contain a worksheet.');
 const relationshipId = firstSheet.getAttributeNS(
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'id',
 );
 const relation = Array.from(relationships.getElementsByTagNameNS('*', 'Relationship'))
  .find((entry) => entry.getAttribute('Id') === relationshipId);
 const target = String(relation?.getAttribute('Target') || '').replace(/\\/g, '/');
 const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
 if (!sheetPath.startsWith('xl/worksheets/') || sheetPath.includes('..')) {
  throw new Error('The first worksheet path in this workbook is invalid.');
 }
 const worksheetXml = archive.file(sheetPath);
 if (!worksheetXml) throw new Error('The first worksheet could not be found.');
 const worksheet = xmlDocument(await worksheetXml.async('text'), 'worksheet');
 const sharedStringsFile = archive.file('xl/sharedStrings.xml');
 const sharedStrings = sharedStringsFile
  ? Array.from(xmlDocument(await sharedStringsFile.async('text'), 'shared strings').getElementsByTagNameNS('*', 'si'))
   .map(xmlText)
  : [];
 const records = [];
 for (const row of Array.from(worksheet.getElementsByTagNameNS('*', 'row'))) {
  const record = [];
  for (const cell of Array.from(row.getElementsByTagNameNS('*', 'c'))) {
   const index = columnIndex(cell.getAttribute('r'));
   if (index < 0) continue;
   const type = cell.getAttribute('t');
   const valueNode = cell.getElementsByTagNameNS('*', 'v')[0];
   const rawValue = valueNode?.textContent || '';
   record[index] = type === 's' ? sharedStrings[Number(rawValue)] || '' : type === 'inlineStr' ? xmlText(cell) : rawValue;
  }
  const normalizedRecord = record.map((value) => value ?? '');
  if (normalizedRecord.some((value) => String(value).trim())) records.push(normalizedRecord);
 }
 return rowsFromRecords(records);
}

async function readWorkbook(file, extension) {
 if (extension === 'csv') {
  if (file.size > MAX_WORKBOOK_BYTES) throw new Error('CSV files must be 10 MB or smaller.');
  return rowsFromRecords(parseCsv(await file.text()));
 }
 return readXlsx(file);
}

function matchingImage(row, files) {
 const requested = basename(row.imageRef);
 const target = slug(requested.replace(/\.[^.]+$/, ''));
 const findExact = (value) => files.filter((file) => slug(basename(file.name).replace(/\.[^.]+$/, '')) === value);
 const requestedMatches = target ? findExact(target) : [];
 if (requestedMatches.length === 1) return requestedMatches[0];
 if (requestedMatches.length > 1) return null;
 const nameMatches = findExact(slug(row.name));
 return nameMatches.length === 1 ? nameMatches[0] : null;
}

function getExtension(name) {
 return String(name || '').split('.').pop().toLowerCase();
}

async function imagesFromZip(file) {
 if (file.size > MAX_ARCHIVE_BYTES) throw new Error('ZIP files must be 25 MB or smaller.');
 const archive = await JSZip.loadAsync(file);
 const entries = Object.values(archive.files).filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/'));
 if (entries.length > 1000) throw new Error('The ZIP contains too many files.');

 let uncompressedTotal = 0;
 const imageEntries = [];
 const workbookEntries = [];
 for (const entry of entries) {
  const extension = getExtension(entry.name);
  const declaredSize = Number(entry._data?.uncompressedSize || 0);
  uncompressedTotal += declaredSize;
  if (uncompressedTotal > MAX_ARCHIVE_UNPACKED_BYTES) {
   throw new Error('The ZIP expands beyond the 100 MB safety limit.');
  }
  if (extension === 'xlsx' || extension === 'csv') workbookEntries.push(entry);
  else if (imageTypes[extension]) imageEntries.push(entry);
 }
 if (workbookEntries.length !== 1) {
  throw new Error('The ZIP must contain exactly one .xlsx or .csv menu file.');
 }
 if (imageEntries.length > MAX_IMAGES) {
  throw new Error(`A ZIP can contain at most ${MAX_IMAGES} product photos.`);
 }

 const images = [];
 for (const entry of imageEntries) {
  const size = Number(entry._data?.uncompressedSize || 0);
  if (size > MAX_IMAGE_BYTES) throw new Error(`${basename(entry.name)} is larger than 5 MB.`);
  const blob = await entry.async('blob');
  if (blob.size > MAX_IMAGE_BYTES) throw new Error(`${basename(entry.name)} is larger than 5 MB.`);
  images.push(new File([blob], entry.name, { type: imageTypes[getExtension(entry.name)] }));
 }
 const workbookEntry = workbookEntries[0];
 const workbookBuffer = await workbookEntry.async('arraybuffer');
 const workbookFile = new File([workbookBuffer], basename(workbookEntry.name));
 return { rows: await readWorkbook(workbookFile, getExtension(workbookEntry.name)), images };
}

function validateRow(row) {
 const errors = [];
 const name = row.name.trim();
 const category = row.category.trim();
 const description = row.description.trim();
 const rawPrice = String(row.price).replace(/[₹,\s]/g, '').trim();
 const price = rawPrice ? Number(rawPrice) : Number.NaN;

 if (!name || name.length > 150) errors.push('Enter a name up to 150 characters.');
 if (!category || category.length > 100) errors.push('Enter a category up to 100 characters.');
 if (!Number.isFinite(price) || price < 0 || price > 99999999.99) errors.push('Enter a valid non-negative price.');
 if (!description || description.length > 500) errors.push('Enter a short description up to 500 characters.');
 if (!row.imageFile) errors.push('Match a product photo.');
 else if (!imageTypes[getExtension(row.imageFile.name)]) errors.push('Use a JPG, PNG or WebP photo.');
 else if (row.imageFile.size > MAX_IMAGE_BYTES) errors.push('Photo must be 5 MB or smaller.');

 return { errors, price };
}

function ImportImagePreview({ file }) {
 const [src, setSrc] = useState('');
 const [dimensions, setDimensions] = useState(null);
 useEffect(() => {
  const url = URL.createObjectURL(file);
  setDimensions(null);
  setSrc(url);
  return () => URL.revokeObjectURL(url);
 }, [file]);
 return src ? <div className="menu-import-photo-preview">
  <img src={src} alt="" onLoad={(event) => setDimensions({
   width: event.currentTarget.naturalWidth,
   height: event.currentTarget.naturalHeight,
  })}/>
  {dimensions && (dimensions.width < 1024 || dimensions.height < 1024)
   && <small role="status">Low resolution: {dimensions.width} × {dimensions.height}px. Use a 1024 × 1024px or larger original for sharper images.</small>}
 </div> : <span className="menu-import-no-image">Loading…</span>;
}

export default function MenuImporter({ api, role }) {
 const [rows, setRows] = useState([]);
 const [assets, setAssets] = useState([]);
 const [items, setItems] = useState([]);
 const [history, setHistory] = useState([]);
 const [sourceName, setSourceName] = useState('');
 const [busy, setBusy] = useState(false);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');

 async function loadData() {
  setLoading(true);
  try {
   const [menuItems, imports] = await Promise.all([api('/menu'), api('/menu/imports')]);
   setItems(menuItems);
   setHistory(imports);
   setError('');
  } catch (loadError) {
   setError(loadError.message);
  } finally {
   setLoading(false);
  }
 }

 useEffect(() => { loadData(); }, []);

 function buildRows(rawRows, imageFiles) {
  const seen = new Set();
  return rawRows.map((raw) => {
   const duplicateInFile = seen.has(normalized(raw.name));
   seen.add(normalized(raw.name));
   return {
    ...raw,
    imageFile: matchingImage(raw, imageFiles),
    imageManuallySelected: false,
    include: !duplicateInFile,
    action: 'skip',
    duplicateInFile,
   };
  });
 }

 async function handleSource(event, sourceType) {
  const selectedFiles = Array.from(event.target.files || []);
  event.target.value = '';
  if (!selectedFiles.length) return;
  setError('');
  setMessage('');
  setRows([]);
  setAssets([]);
  setSourceName('');
  setBusy(true);
  try {
   let rawRows;
   let imageFiles = [];
   let displayName = selectedFiles[0].name;
   if (sourceType === 'zip') {
    if (selectedFiles.length !== 1) throw new Error('Choose one ZIP archive at a time.');
    const result = await imagesFromZip(selectedFiles[0]);
    rawRows = result.rows;
    imageFiles = result.images;
   } else if (sourceType === 'folder') {
    const workbooks = selectedFiles.filter((file) => ['xlsx', 'csv'].includes(getExtension(file.name)));
    if (workbooks.length !== 1) throw new Error('The selected folder must contain exactly one .xlsx or .csv menu file.');
    imageFiles = selectedFiles.filter((file) => imageTypes[getExtension(file.name)]);
    if (imageFiles.length > MAX_IMAGES) throw new Error(`A folder can contain at most ${MAX_IMAGES} product photos.`);
    rawRows = await readWorkbook(workbooks[0], getExtension(workbooks[0].name));
    displayName = workbooks[0].name;
   } else {
    if (selectedFiles.length !== 1) throw new Error('Choose one .xlsx or .csv file at a time.');
    const extension = getExtension(selectedFiles[0].name);
    if (!['xlsx', 'csv'].includes(extension)) throw new Error('Choose an .xlsx or .csv menu file.');
    rawRows = await readWorkbook(selectedFiles[0], extension);
   }
   setAssets(imageFiles);
   setRows(buildRows(rawRows, imageFiles));
   setSourceName(displayName);
  } catch (parseError) {
   setError(parseError.message || 'The selected files could not be read.');
  } finally {
   setBusy(false);
  }
 }

 function addImageFiles(event) {
  const selected = Array.from(event.target.files || []);
  event.target.value = '';
  if (!selected.length) return;
  const nextAssets = [...assets, ...selected];
  if (nextAssets.length > MAX_IMAGES) {
   setError(`Choose no more than ${MAX_IMAGES} product photos.`);
   return;
  }
  const oversized = selected.find((file) => file.size > MAX_IMAGE_BYTES);
  if (oversized) {
   setError(`${oversized.name} is larger than 5 MB.`);
   return;
  }
  if (selected.some((file) => !imageTypes[getExtension(file.name)])) {
   setError('Photos must be JPG, PNG or WebP files.');
   return;
  }
  setError('');
  setAssets(nextAssets);
  setRows((current) => current.map((row) => row.imageManuallySelected
   ? row
   : { ...row, imageFile: matchingImage(row, nextAssets) }));
 }

 function updateRow(index, changes) {
  setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row));
 }

 const assessedRows = useMemo(() => rows.map((row) => ({
  ...row,
  ...validateRow(row),
  existingMatches: items.filter((item) => normalized(item.name) === normalized(row.name)),
 })), [items, rows]);
 const includedRows = assessedRows.filter((row) => row.include);
 const validIncludedRows = includedRows.filter((row) =>
  row.errors.length === 0
  && !row.duplicateInFile
  && (!row.existingMatches.length || row.action === 'update'),
 );
 const blockedIncludedRows = includedRows.filter((row) => row.errors.length > 0 || row.duplicateInFile).length;
 const skippedExistingRows = includedRows.filter((row) => row.existingMatches.length > 0 && row.action === 'skip').length;

 async function publishImport() {
  if (!validIncludedRows.length || blockedIncludedRows) return;
  if (!window.confirm(`Publish ${validIncludedRows.length} menu item${validIncludedRows.length === 1 ? '' : 's'}? Existing items marked Update will be changed.`)) return;
  setError('');
  setMessage('');
  setBusy(true);
  const formData = new FormData();
  const payload = [];
  for (const row of validIncludedRows) {
   const imageIndex = payload.length;
   payload.push({
    name: row.name.trim(),
    category: row.category.trim(),
    price: row.price,
    description: row.description.trim(),
    action: row.existingMatches.length ? 'update' : 'insert',
    duplicate_id: row.existingMatches.length ? Number(row.duplicateId || row.existingMatches[0].id) : null,
    image_index: imageIndex,
   });
   formData.append('images', row.imageFile, row.imageFile.name);
  }
  formData.append('rows', JSON.stringify(payload));
  formData.append('source_name', sourceName.slice(0, 255));
  try {
   const result = await api('/menu/import', { method: 'POST', body: formData });
   setMessage(`Import complete: ${result.inserted} added, ${result.updated} updated.`);
   setRows([]);
   setAssets([]);
   setSourceName('');
   await loadData();
  } catch (publishError) {
   setError(publishError.message);
  } finally {
   setBusy(false);
  }
 }

 async function rollback(batch) {
  if (batch.status !== 'IMPORTED') return;
  if (!window.confirm(`Roll back import #${batch.id}? Added items will be taken out of stock; updated items will be restored.`)) return;
  setError('');
  setMessage('');
  setBusy(true);
  try {
   const result = await api(`/menu/imports/${batch.id}/rollback`, { method: 'POST' });
   setMessage(`Import #${batch.id} rolled back: ${result.restored} updated items restored, ${result.deactivated} added items taken out of stock.`);
   await loadData();
  } catch (rollbackError) {
   setError(rollbackError.message);
  } finally {
   setBusy(false);
  }
 }

 return <main className="menu-import-page">
  <div className="menu-import-heading">
   <div><Link to="/menu" className="menu-import-back">← Menu Management</Link><h1>Smart Menu Importer</h1><p>Upload a menu, review every field, then confirm before publishing.</p></div>
   <span className="menu-import-badge">ADMIN REVIEW REQUIRED</span>
  </div>
  <section className="menu-import-upload">
   <div className="menu-import-upload-heading"><div><small>STEP 1</small><h2>Upload menu data and photos</h2><p>One menu file per import. Photos are matched by filename or item name.</p></div></div>
   <div className="menu-import-options">
    <label className="menu-import-option"><span>▤</span><b>Excel or CSV</b><small>.xlsx or .csv; add photos below</small><input type="file" accept=".xlsx,.csv" onChange={(event) => handleSource(event, 'sheet')}/></label>
    <label className="menu-import-option"><span>▧</span><b>ZIP bundle</b><small>One .xlsx/.csv plus an images folder</small><input type="file" accept=".zip,application/zip" onChange={(event) => handleSource(event, 'zip')}/></label>
    <label className="menu-import-option"><span>▦</span><b>Menu folder</b><small>One spreadsheet and its product photos</small><input type="file" multiple webkitdirectory="" directory="" onChange={(event) => handleSource(event, 'folder')}/></label>
   </div>
   <div className="menu-import-upload-footer">
    <p>    Required columns: <b>Name, Category, Price</b>. Short descriptions are required before publishing; fill any missing ones in the preview. Add an Image column for exact photo matching; otherwise filenames are matched to item names.</p>
    {rows.length > 0 && <label className="menu-import-add-photos">＋ Add or replace photo files<input type="file" multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={addImageFiles}/></label>}
   </div>
   {busy && rows.length === 0 && <p className="menu-import-loading" role="status">Reading and matching files…</p>}
  </section>
  {error && <p className="menu-import-message error" role="alert">{error}</p>}
  {message && <p className="menu-import-message success" role="status">{message}</p>}

  {rows.length > 0 && <section className="menu-import-preview">
   <div className="menu-import-preview-heading"><div><small>STEP 2</small><h2>Review import preview</h2><p>{sourceName} · {rows.length} row{rows.length === 1 ? '' : 's'} · {assets.length} photo{assets.length === 1 ? '' : 's'}</p></div><button type="button" className="menu-import-clear" disabled={busy} onClick={() => { setRows([]); setAssets([]); setSourceName(''); }}>Clear preview</button></div>
   <div className="menu-import-table-wrap"><table className="menu-import-table"><thead><tr><th>Include / Photo</th><th>Name</th><th>Category</th><th>Price (₹)</th><th>Short description</th><th>Existing item</th></tr></thead>
    <tbody>{assessedRows.map((row, index) => {
     const issueText = row.errors.join(' ');
     return <tr key={`${row.name}-${index}`} className={row.errors.length || row.duplicateInFile ? 'has-issue' : ''}>
      <td><div className="menu-import-image-cell"><label className="menu-import-include"><input type="checkbox" checked={row.include} onChange={(event) => updateRow(index, { include: event.target.checked })}/>Include</label>{row.imageFile ? <ImportImagePreview file={row.imageFile}/> : <span className="menu-import-no-image">No photo</span>}<select aria-label={`Photo for ${row.name}`} value={row.imageFile ? assets.indexOf(row.imageFile) : ''} onChange={(event) => updateRow(index, { imageFile: event.target.value === '' ? null : assets[Number(event.target.value)] || null, imageManuallySelected: true })}><option value="">Select photo…</option>{assets.map((file, fileIndex) => <option key={`${file.name}-${fileIndex}`} value={fileIndex}>{file.name}</option>)}</select>{row.include && (issueText || row.duplicateInFile) && <small className="menu-import-row-issue">{row.duplicateInFile ? 'Duplicate in this file. ' : ''}{issueText}</small>}</div></td>
      <td><input aria-label="Item name" maxLength="150" value={row.name} onChange={(event) => updateRow(index, { name: event.target.value })}/></td>
      <td><input aria-label="Category" maxLength="100" value={row.category} onChange={(event) => updateRow(index, { category: event.target.value })}/></td>
      <td><input aria-label="Price" inputMode="decimal" value={row.price} onChange={(event) => updateRow(index, { price: event.target.value })}/></td>
      <td><textarea aria-label="Short description" maxLength="500" rows="2" value={row.description} onChange={(event) => updateRow(index, { description: event.target.value })}/>{!row.description.trim() && <small className="menu-import-draft-note">Description required before publishing; add a draft manually.</small>}</td>
      <td>{row.duplicateInFile ? <span className="menu-import-warning">Duplicate in this file. Exclude one copy.</span> : row.existingMatches.length > 0 ? <label className="menu-import-duplicate">Existing: {row.existingMatches.map((item) => <span key={item.id}>{item.name}</span>)}<select value={row.action === 'update' ? `update:${row.duplicateId || row.existingMatches[0].id}` : 'skip'} onChange={(event) => {const [action, id] = event.target.value.split(':'); updateRow(index, { action, duplicateId: id || null });}}><option value="skip">Skip existing (default)</option>{row.existingMatches.map((item) => <option key={item.id} value={`update:${item.id}`}>Update #{item.id}</option>)}</select></label> : <span className="menu-import-new">New item</span>}</td>
     </tr>;
    })}</tbody></table></div>
   <div className="menu-import-confirm-row"><div><b>{validIncludedRows.length} ready</b><span>{blockedIncludedRows} included row{blockedIncludedRows === 1 ? '' : 's'} need attention · {skippedExistingRows} existing item{skippedExistingRows === 1 ? '' : 's'} will be skipped</span></div><button type="button" className="primary" disabled={busy || !validIncludedRows.length || blockedIncludedRows > 0} onClick={publishImport}>{busy ? 'Publishing…' : `Confirm & Publish ${validIncludedRows.length}`}</button></div>
  </section>}

  <section className="menu-import-history">
   <div><small>STEP 3</small><h2>Import history</h2><p>Review completed imports. Rollback is available to admins.</p></div>
   {loading ? <p>Loading import history…</p> : history.length ? <div className="menu-import-history-list">{history.map((batch) => <article key={batch.id}><div><b>Import #{batch.id}</b><span>{batch.source_name || 'Menu upload'} · {new Date(batch.created_at).toLocaleString('en-IN')}</span><small>{batch.inserted} added · {batch.updated} updated · {batch.imported_by}</small></div><span className={`menu-import-status ${batch.status.toLowerCase()}`}>{batch.status.replace('_', ' ')}</span>{role === 'ADMIN' && <button type="button" disabled={busy || batch.status !== 'IMPORTED'} onClick={() => rollback(batch)}>Rollback</button>}</article>)}</div> : <p className="menu-import-empty">No imports yet.</p>}
  </section>
 </main>;
}
