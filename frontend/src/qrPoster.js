import QRCode from 'qrcode';

function loadImage(source, description) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${description}.`));
    image.src = source;
  });
}

export async function generateTablePoster(table, qrUrl) {
  const tableName = String(table?.table_name || table?.name || '').trim();
  if (!tableName) throw new Error('Table name is required to generate a poster.');
  if (!qrUrl) throw new Error('Table QR URL is missing.');

  const templateUrl = `${import.meta.env.BASE_URL}qr-poster-template.png`;
  const qrDataUrl = await QRCode.toDataURL(qrUrl, {
    width: 900,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  const [template, qrImage] = await Promise.all([
    loadImage(templateUrl, 'the QR poster template'),
    loadImage(qrDataUrl, 'the table QR code'),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = template.naturalWidth;
  canvas.height = template.naturalHeight;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the QR poster canvas.');
  context.drawImage(template, 0, 0);

  const width = canvas.width;
  const height = canvas.height;
  const qrSize = width * 0.46;
  const qrX = (width - qrSize) / 2;
  const qrY = height * 0.393;
  context.drawImage(qrImage, qrX, qrY, qrSize, qrSize);

  const poster = await new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export the QR poster image.'));
    }, 'image/png');
  });
  const objectUrl = URL.createObjectURL(poster);
  const link = document.createElement('a');
  const fileName = tableName.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'table';
  link.download = `${fileName}-QR-poster.png`;
  link.href = objectUrl;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
