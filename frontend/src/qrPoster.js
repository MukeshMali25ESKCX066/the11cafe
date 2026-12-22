import QRCode from 'qrcode';
import {jsPDF} from 'jspdf';

export const QR_QUIET_ZONE = 4;
export const QR_PANEL_MAX_WIDTH_RATIO = 0.54;
export const QR_PANEL_CENTER_Y_RATIO = 0.545;
export const QR_BORDER_WIDTH_RATIO = 0.003;
export const QR_LOGO_WIDTH_RATIO = 0.19;
export const QR_LOGO_PADDING_RATIO = 0.1;
export const POSTER_WEBSITE_URL = 'https://the11.cafe/';

const POSTER_SCALE = 3;
const QR_BORDER_COLOR = '#02a64f';
const QR_RENDERER_COLOR = {dark: '#000000', light: '#FFFFFF'};
const POSTER_FEATURES_TOP_RATIO = 0.795;

function loadImage(source, description) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const resolvedSource = new URL(source, window.location.href);
    if (['http:', 'https:'].includes(resolvedSource.protocol)
      && resolvedSource.origin !== window.location.origin) {
      image.crossOrigin = 'anonymous';
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${description}.`));
    image.src = source;
  });
}

function drawRoundedRect(context, x, y, width, height, radius) {
  const right = x + width;
  const bottom = y + height;
  const curve = Math.min(radius, width / 2, height / 2);

  context.beginPath();
  context.moveTo(x + curve, y);
  context.arcTo(right, y, right, bottom, curve);
  context.arcTo(right, bottom, x, bottom, curve);
  context.arcTo(x, bottom, x, y, curve);
  context.arcTo(x, y, right, y, curve);
  context.closePath();
}

function canvasToPng(canvas, description) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(`Could not export ${description} as PNG.`));
    }, 'image/png');
  });
}

export function createQrRenderPlan(qrUrl, posterWidth) {
  if (typeof qrUrl !== 'string' || !qrUrl.trim()) {
    throw new Error('Table QR URL is missing.');
  }
  if (!Number.isFinite(posterWidth) || posterWidth <= 0) {
    throw new Error('Poster width must be positive.');
  }

  const qr = QRCode.create(qrUrl, {errorCorrectionLevel: 'H'});
  const moduleCount = qr.modules.size;
  const totalModuleCount = moduleCount + QR_QUIET_ZONE * 2;
  const maxPanelSide = Math.round(posterWidth * QR_PANEL_MAX_WIDTH_RATIO);
  const borderWidth = Math.max(1, Math.round(posterWidth * QR_BORDER_WIDTH_RATIO));
  const moduleSize = Math.floor((maxPanelSide - borderWidth * 2) / totalModuleCount);
  if (moduleSize < 1) throw new Error('Table QR URL is too long to render.');

  const qrSize = totalModuleCount * moduleSize;
  const panelSide = qrSize + borderWidth * 2;
  const dataAreaWidth = moduleCount * moduleSize;
  const logoWidth = dataAreaWidth * QR_LOGO_WIDTH_RATIO;
  const logoCircleSize = logoWidth * (1 + QR_LOGO_PADDING_RATIO * 2);

  return {
    posterWidth,
    maxPanelSide,
    borderWidth,
    moduleCount,
    totalModuleCount,
    moduleSize,
    qrSize,
    panelSide,
    logoWidth,
    logoCircleSize,
    outerRadius: Math.round(posterWidth * 0.012),
    innerRadius: 22,
    options: {
      width: qrSize,
      margin: QR_QUIET_ZONE,
      errorCorrectionLevel: 'H',
      color: QR_RENDERER_COLOR,
    },
  };
}

export function calculatePosterQrPanel(posterWidth, posterHeight, plan) {
  if (![posterWidth, posterHeight, plan?.panelSide].every(Number.isFinite)
    || posterWidth <= 0 || posterHeight <= 0 || plan.panelSide <= 0
    || plan.panelSide > posterWidth * QR_PANEL_MAX_WIDTH_RATIO + 1) {
    throw new Error('Poster dimensions must be positive and fit the QR panel.');
  }

  return {
    x: Math.round((posterWidth - plan.panelSide) / 2),
    y: Math.round(posterHeight * QR_PANEL_CENTER_Y_RATIO - plan.panelSide / 2),
    width: plan.panelSide,
    height: plan.panelSide,
  };
}

export function calculateWebsiteLabelBox(posterWidth, posterHeight, panel) {
  if (![posterWidth, posterHeight, panel?.x, panel?.y, panel?.width, panel?.height].every(Number.isFinite)
    || posterWidth <= 0 || posterHeight <= 0 || panel.width <= 0 || panel.height <= 0) {
    throw new Error('Poster dimensions must be positive to place the website link.');
  }
  const top = panel.y + panel.height + Math.round(posterWidth * 0.006);
  const bottom = Math.floor(posterHeight * POSTER_FEATURES_TOP_RATIO) - Math.round(posterWidth * 0.006);
  const height = bottom - top;
  if (height < posterWidth * 0.05) {
    throw new Error('The QR code leaves insufficient space for the website details.');
  }
  const width = Math.round(panel.width * 0.9);
  return {
    x: Math.round((posterWidth - width) / 2),
    y: top,
    width,
    height,
  };
}

function paintQrPanel(context, panel, qrImage, plan) {
  context.fillStyle = QR_BORDER_COLOR;
  drawRoundedRect(context, panel.x, panel.y, panel.width, panel.height, plan.outerRadius);
  context.fill();

  const whiteX = panel.x + plan.borderWidth;
  const whiteY = panel.y + plan.borderWidth;
  const whiteSize = panel.width - plan.borderWidth * 2;
  context.fillStyle = '#FFFFFF';
  drawRoundedRect(context, whiteX, whiteY, whiteSize, whiteSize, plan.innerRadius);
  context.fill();

  context.imageSmoothingEnabled = false;
  context.drawImage(qrImage, whiteX, whiteY, plan.qrSize, plan.qrSize);
}

function drawWebsiteDetails(context, box) {
  const centerX = box.x + box.width / 2;
  const radius = Math.min(24, box.height / 8);
  context.fillStyle = '#FFFFFF';
  drawRoundedRect(context, box.x, box.y, box.width, box.height, radius);
  context.fill();
  context.strokeStyle = '#8bd8ba';
  context.lineWidth = Math.max(2, box.width * 0.002);
  drawRoundedRect(context, box.x, box.y, box.width, box.height, radius);
  context.stroke();

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#064E3B';
  context.font = '700 32px Arial, sans-serif';
  context.fillText('VISIT OUR WEBSITE', centerX, box.y + box.height * 0.23);

  context.fillStyle = '#08794f';
  context.font = '700 44px Arial, sans-serif';
  context.fillText(POSTER_WEBSITE_URL, centerX, box.y + box.height * 0.52);
  const urlWidth = context.measureText(POSTER_WEBSITE_URL).width;
  context.fillRect(centerX - urlWidth / 2, box.y + box.height * 0.52 + 27, urlWidth, 3);

  context.fillStyle = '#164635';
  context.font = '600 30px Arial, sans-serif';
  context.fillText('Enjoy Your Experience!', centerX, box.y + box.height * 0.81);
  context.textAlign = 'start';
  context.textBaseline = 'alphabetic';
}

function clearLegacyTemplateQrArea(context, template, canvas, panel) {
  const left = template.naturalWidth * 0.105;
  const right = template.naturalWidth * 0.895;
  const top = template.naturalHeight * 0.36;
  const bottom = template.naturalHeight * 0.78;
  const scaleX = canvas.width / template.naturalWidth;
  const scaleY = canvas.height / template.naturalHeight;

  context.drawImage(
    template,
    left,
    top,
    right - left,
    1,
    left * scaleX,
    top * scaleY,
    (right - left) * scaleX,
    panel.y - top * scaleY,
  );
  context.drawImage(
    template,
    left,
    bottom,
    right - left,
    1,
    left * scaleX,
    panel.y + panel.height,
    (right - left) * scaleX,
    bottom * scaleY - (panel.y + panel.height),
  );

  const leftBackground = context.createLinearGradient(0, panel.y, 0, panel.y + panel.height);
  leftBackground.addColorStop(0, '#f8fdfc');
  leftBackground.addColorStop(1, '#eaf9f4');
  context.fillStyle = leftBackground;
  context.fillRect(left * scaleX, panel.y, panel.x - left * scaleX, panel.height);

  const panelRight = panel.x + panel.width;
  const rightBackground = context.createLinearGradient(0, panel.y, 0, panel.y + panel.height);
  rightBackground.addColorStop(0, '#f6fdfb');
  rightBackground.addColorStop(1, '#e8f8f2');
  context.fillStyle = rightBackground;
  context.fillRect(panelRight, panel.y, right * scaleX - panelRight, panel.height);
}

async function renderTablePoster(table, qr) {
  const tableName = String(table?.table_name || table?.name || '').trim();
  if (!tableName) throw new Error('Table name is required to generate a poster.');
  if (!qr?.codeImage || !qr.plan) throw new Error('Table QR image is missing.');

  const templateUrl = `${import.meta.env.BASE_URL}qr-poster-template.png`;
  const [template, qrImage] = await Promise.all([
    loadImage(templateUrl, 'the QR poster template'),
    loadImage(qr.codeImage, 'the table QR image'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = template.naturalWidth * POSTER_SCALE;
  canvas.height = template.naturalHeight * POSTER_SCALE;
  if (canvas.width !== qr.plan.posterWidth) {
    throw new Error('Poster template dimensions changed; regenerate the table QR.');
  }

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the QR poster canvas.');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(template, 0, 0, canvas.width, canvas.height);

  const panel = calculatePosterQrPanel(canvas.width, canvas.height, qr.plan);
  const websiteLabelBox = calculateWebsiteLabelBox(canvas.width, canvas.height, panel);
  clearLegacyTemplateQrArea(context, template, canvas, panel);
  paintQrPanel(context, panel, qrImage, qr.plan);
  drawWebsiteDetails(context, websiteLabelBox);

  return {canvas, tableName, websiteLabelBox};
}

function posterFileName(tableName, extension) {
  const fileName = tableName.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'table';
  return `${fileName}-QR-poster.${extension}`;
}

export async function createTableQrImage(qrUrl) {
  const template = await loadImage(
    `${import.meta.env.BASE_URL}qr-poster-template.png`,
    'the QR poster template',
  );
  const posterWidth = template.naturalWidth * POSTER_SCALE;
  const plan = createQrRenderPlan(qrUrl, posterWidth);
  const [qrDataUrl, logo] = await Promise.all([
    QRCode.toDataURL(qrUrl, plan.options),
    loadImage(`${import.meta.env.BASE_URL}logo.png`, 'the cafe logo'),
  ]);
  const qrImage = await loadImage(qrDataUrl, 'the table QR code');

  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = plan.qrSize;
  qrCanvas.height = plan.qrSize;
  const qrContext = qrCanvas.getContext('2d');
  if (!qrContext) throw new Error('Could not prepare the table QR image.');
  qrContext.imageSmoothingEnabled = false;
  qrContext.drawImage(qrImage, 0, 0, plan.qrSize, plan.qrSize);

  const center = plan.qrSize / 2;
  qrContext.beginPath();
  qrContext.arc(center, center, plan.logoCircleSize / 2, 0, Math.PI * 2);
  qrContext.fillStyle = '#FFFFFF';
  qrContext.fill();
  qrContext.save();
  qrContext.clip();
  qrContext.imageSmoothingEnabled = true;
  qrContext.imageSmoothingQuality = 'high';
  qrContext.drawImage(
    logo,
    center - plan.logoWidth / 2,
    center - plan.logoWidth / 2,
    plan.logoWidth,
    plan.logoWidth,
  );
  qrContext.restore();

  const panelCanvas = document.createElement('canvas');
  panelCanvas.width = plan.panelSide;
  panelCanvas.height = plan.panelSide;
  const panelContext = panelCanvas.getContext('2d');
  if (!panelContext) throw new Error('Could not prepare the table QR panel.');
  const panel = {x: 0, y: 0, width: plan.panelSide, height: plan.panelSide};
  paintQrPanel(panelContext, panel, qrCanvas, plan);

  return {
    image: panelCanvas.toDataURL('image/png'),
    codeImage: qrCanvas.toDataURL('image/png'),
    plan,
  };
}

export async function generateTablePoster(table, qr) {
  const {canvas, tableName} = await renderTablePoster(table, qr);
  const poster = await canvasToPng(canvas, 'the QR poster');
  const objectUrl = URL.createObjectURL(poster);
  const link = document.createElement('a');
  link.download = posterFileName(tableName, 'png');
  link.href = objectUrl;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function generateTablePosterPdf(table, qr) {
  const {canvas, tableName, websiteLabelBox} = await renderTablePoster(table, qr);
  const posterImage = canvas.toDataURL('image/png');
  const pageWidth = 8 * 72;
  const pageHeight = 12 * 72;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: [pageWidth, pageHeight],
    compress: true,
  });
  pdf.addImage(posterImage, 'PNG', 0, 0, pageWidth, pageHeight);

  const scaleX = pageWidth / canvas.width;
  const scaleY = pageHeight / canvas.height;
  const linkX = websiteLabelBox.x + websiteLabelBox.width * 0.08;
  const linkY = websiteLabelBox.y + websiteLabelBox.height * 0.37;
  pdf.link(
    linkX * scaleX,
    linkY * scaleY,
    websiteLabelBox.width * 0.84 * scaleX,
    websiteLabelBox.height * 0.28 * scaleY,
    {url: POSTER_WEBSITE_URL},
  );
  pdf.save(posterFileName(tableName, 'pdf'));
}
