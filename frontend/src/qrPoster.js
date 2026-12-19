import QRCode from 'qrcode';

const QR_IMAGE_SIZE_RATIO = 0.92;
const POSTER_QR_SIZE_RATIO = 0.98;

function loadImage(source, description) {
  return new Promise((resolve, reject) => {
    const image = new Image();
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

export function calculatePosterQrLayout(imageWidth, imageHeight, area) {
  if (![imageWidth, imageHeight, area?.x, area?.y, area?.width, area?.height]
    .every(Number.isFinite)
    || imageWidth <= 0 || imageHeight <= 0 || area.width <= 0 || area.height <= 0) {
    throw new Error('QR image and poster frame dimensions must be positive.');
  }

  const sourceSize = Math.min(imageWidth, imageHeight) * QR_IMAGE_SIZE_RATIO;
  const destinationSize = Math.min(area.width, area.height) * POSTER_QR_SIZE_RATIO;
  return {
    sourceX: (imageWidth - sourceSize) / 2,
    sourceY: (imageHeight - sourceSize) / 2,
    sourceSize,
    destinationX: area.x + (area.width - destinationSize) / 2,
    destinationY: area.y + (area.height - destinationSize) / 2,
    destinationSize,
  };
}

export async function createTableQrImage(qrUrl) {
  if (!qrUrl) throw new Error('Table QR URL is missing.');

  const canvasSize = 1800;
  const qrSize = canvasSize * QR_IMAGE_SIZE_RATIO;
  const qrDataUrl = await QRCode.toDataURL(qrUrl, {
    width: qrSize,
    margin: 4,
    errorCorrectionLevel: 'H',
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  const [qrImage, logo] = await Promise.all([
    loadImage(qrDataUrl, 'the table QR code'),
    loadImage(`${import.meta.env.BASE_URL}logo.png`, 'the cafe logo'),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the table QR image.');

  context.fillStyle = '#07553e';
  drawRoundedRect(context, 0, 0, canvas.width, canvas.height, canvasSize * 0.068333);
  context.fill();
  context.fillStyle = '#ffffff';
  drawRoundedRect(
    context,
    canvasSize * 0.02,
    canvasSize * 0.02,
    canvas.width - canvasSize * 0.04,
    canvas.height - canvasSize * 0.04,
    canvasSize * 0.051667,
  );
  context.fill();
  context.imageSmoothingEnabled = false;
  const qrOffset = (canvasSize - qrSize) / 2;
  context.drawImage(qrImage, qrOffset, qrOffset, qrSize, qrSize);

  const logoCircleSize = qrSize * 0.17;
  const logoSize = qrSize * 0.15;
  const center = canvas.width / 2;
  context.beginPath();
  context.arc(center, center, logoCircleSize / 2, 0, Math.PI * 2);
  context.fillStyle = '#ffffff';
  context.fill();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(logo, center - logoSize / 2, center - logoSize / 2, logoSize, logoSize);

  return canvas.toDataURL('image/png');
}

export async function generateTablePoster(table, qrImageDataUrl) {
  const tableName = String(table?.table_name || table?.name || '').trim();
  if (!tableName) throw new Error('Table name is required to generate a poster.');
  if (!qrImageDataUrl) throw new Error('Table QR image is missing.');

  const templateUrl = `${import.meta.env.BASE_URL}qr-poster-template.png`;
  const [template, qrImage] = await Promise.all([
    loadImage(templateUrl, 'the QR poster template'),
    loadImage(qrImageDataUrl, 'the table QR image'),
  ]);
  const posterScale = 3;
  const canvas = document.createElement('canvas');
  canvas.width = template.naturalWidth * posterScale;
  canvas.height = template.naturalHeight * posterScale;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the QR poster canvas.');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(template, 0, 0, canvas.width, canvas.height);

  const qrArea = {
    x: canvas.width * 0.125,
    y: canvas.height * 0.374,
    width: canvas.width * 0.75,
    height: canvas.height * 0.392,
  };
  context.fillStyle = '#ffffff';
  drawRoundedRect(
    context,
    qrArea.x,
    qrArea.y,
    qrArea.width,
    qrArea.height,
    canvas.width * 0.015625,
  );
  context.fill();

  const qrLayout = calculatePosterQrLayout(qrImage.naturalWidth, qrImage.naturalHeight, qrArea);
  context.imageSmoothingEnabled = false;
  context.drawImage(
    qrImage,
    qrLayout.sourceX,
    qrLayout.sourceY,
    qrLayout.sourceSize,
    qrLayout.sourceSize,
    qrLayout.destinationX,
    qrLayout.destinationY,
    qrLayout.destinationSize,
    qrLayout.destinationSize,
  );

  const poster = await canvasToPng(canvas, 'the QR poster');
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
