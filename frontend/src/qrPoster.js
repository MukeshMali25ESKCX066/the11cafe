import QRCode from 'qrcode';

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
  const pillX = width * 0.22;
  const pillY = height * 0.272;
  const pillWidth = width * 0.56;
  const pillHeight = height * 0.068;

  const pillGradient = context.createLinearGradient(pillX, pillY, pillX + pillWidth, pillY);
  pillGradient.addColorStop(0, '#003b0d');
  pillGradient.addColorStop(0.5, '#064d16');
  pillGradient.addColorStop(1, '#003a0c');
  context.fillStyle = pillGradient;
  drawRoundedRect(context, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
  context.fill();

  context.fillStyle = '#ffffff';
  context.font = `700 ${Math.round(width * 0.078)}px Arial`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(tableName, width / 2, pillY + pillHeight / 2, pillWidth * 0.9);

  const qrMaskX = width * 0.247;
  const qrMaskY = height * 0.36;
  context.fillStyle = '#ffffff';
  context.fillRect(qrMaskX, qrMaskY, width * 0.506, height * 0.333);

  const qrSize = width * 0.49;
  const qrX = (width - qrSize) / 2;
  const qrY = height * 0.365;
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
