import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import jsQR from 'jsqr';
import {PNG} from 'pngjs';
import QRCode from 'qrcode';
import {
  calculatePosterQrPanel,
  calculateWebsiteLabelBox,
  createQrRenderPlan,
  POSTER_WEBSITE_URL,
  QR_BORDER_WIDTH_RATIO,
  QR_LOGO_PADDING_RATIO,
  QR_LOGO_WIDTH_RATIO,
  QR_PANEL_CENTER_Y_RATIO,
  QR_PANEL_MAX_WIDTH_RATIO,
  QR_QUIET_ZONE,
} from './qrPoster.js';

const POSTER_WIDTH = 2304;
const POSTER_HEIGHT = 3456;
const logo = PNG.sync.read(readFileSync(fileURLToPath(new URL('../public/logo.png', import.meta.url))));

function setPixel(image, x, y, color) {
  const offset = (y * image.width + x) * 4;
  image.data[offset] = color[0];
  image.data[offset + 1] = color[1];
  image.data[offset + 2] = color[2];
  image.data[offset + 3] = 255;
}

function fillRoundedRect(image, x, y, width, height, radius, color) {
  const right = x + width;
  const bottom = y + height;
  const minX = Math.max(0, Math.floor(x));
  const maxX = Math.min(image.width, Math.ceil(right));
  const minY = Math.max(0, Math.floor(y));
  const maxY = Math.min(image.height, Math.ceil(bottom));
  const radiusSquared = radius * radius;
  const leftCenter = x + radius;
  const rightCenter = right - radius;
  const topCenter = y + radius;
  const bottomCenter = bottom - radius;

  for (let py = minY; py < maxY; py += 1) {
    for (let px = minX; px < maxX; px += 1) {
      const nearestX = Math.max(leftCenter, Math.min(rightCenter, px + 0.5));
      const nearestY = Math.max(topCenter, Math.min(bottomCenter, py + 0.5));
      if ((px + 0.5 - nearestX) ** 2 + (py + 0.5 - nearestY) ** 2 <= radiusSquared) {
        setPixel(image, px, py, color);
      }
    }
  }
}

function compositeLogo(image, plan) {
  const center = image.width / 2;
  const circleRadius = plan.logoCircleSize / 2;
  const logoSize = Math.round(plan.logoWidth);
  const logoOffset = Math.floor((image.width - logoSize) / 2);

  for (let y = Math.floor(center - circleRadius); y < Math.ceil(center + circleRadius); y += 1) {
    for (let x = Math.floor(center - circleRadius); x < Math.ceil(center + circleRadius); x += 1) {
      if ((x + 0.5 - center) ** 2 + (y + 0.5 - center) ** 2 > circleRadius ** 2) continue;
      setPixel(image, x, y, [255, 255, 255]);
    }
  }

  for (let y = 0; y < logoSize; y += 1) {
    for (let x = 0; x < logoSize; x += 1) {
      const sourceOffset = (
        Math.floor(y * logo.height / logoSize) * logo.width
        + Math.floor(x * logo.width / logoSize)
      ) * 4;
      const targetOffset = ((logoOffset + y) * image.width + logoOffset + x) * 4;
      const alpha = logo.data[sourceOffset + 3] / 255;
      image.data[targetOffset] = Math.round(logo.data[sourceOffset] * alpha + 255 * (1 - alpha));
      image.data[targetOffset + 1] = Math.round(logo.data[sourceOffset + 1] * alpha + 255 * (1 - alpha));
      image.data[targetOffset + 2] = Math.round(logo.data[sourceOffset + 2] * alpha + 255 * (1 - alpha));
      image.data[targetOffset + 3] = 255;
    }
  }
}

function createPoster(qrImage, plan) {
  const poster = new PNG({width: POSTER_WIDTH, height: POSTER_HEIGHT});
  poster.data.fill(255);
  const panel = calculatePosterQrPanel(POSTER_WIDTH, POSTER_HEIGHT, plan);
  const green = [2, 166, 79];
  const white = [255, 255, 255];

  fillRoundedRect(poster, panel.x, panel.y, panel.width, panel.height, plan.outerRadius, green);
  fillRoundedRect(
    poster,
    panel.x + plan.borderWidth,
    panel.y + plan.borderWidth,
    panel.width - plan.borderWidth * 2,
    panel.height - plan.borderWidth * 2,
    plan.innerRadius,
    white,
  );
  for (let y = 0; y < qrImage.height; y += 1) {
    const sourceStart = y * qrImage.width * 4;
    const sourceEnd = sourceStart + qrImage.width * 4;
    const targetStart = ((panel.y + plan.borderWidth + y) * poster.width
      + panel.x + plan.borderWidth) * 4;
    poster.data.set(qrImage.data.subarray(sourceStart, sourceEnd), targetStart);
  }
  return poster;
}

function resizeNearest(image, width) {
  const height = Math.round(image.height * width / image.width);
  const resized = new PNG({width, height});
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.floor(y * image.height / height);
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.floor(x * image.width / width);
      const sourceOffset = (sourceY * image.width + sourceX) * 4;
      const targetOffset = (y * width + x) * 4;
      resized.data[targetOffset] = image.data[sourceOffset];
      resized.data[targetOffset + 1] = image.data[sourceOffset + 1];
      resized.data[targetOffset + 2] = image.data[sourceOffset + 2];
      resized.data[targetOffset + 3] = image.data[sourceOffset + 3];
    }
  }
  return resized;
}

function decodePng(image) {
  return jsQR(new Uint8ClampedArray(image.data), image.width, image.height)?.data;
}

test('QR panel geometry follows the requested ratios and tight border fit', () => {
  const url = 'https://the11cafe.vercel.app/customer/qr-token-table-01';
  const plan = createQrRenderPlan(url, POSTER_WIDTH);
  const panel = calculatePosterQrPanel(POSTER_WIDTH, POSTER_HEIGHT, plan);

  assert.equal(QR_QUIET_ZONE, 4);
  assert.equal(plan.borderWidth, Math.round(POSTER_WIDTH * QR_BORDER_WIDTH_RATIO));
  assert.equal(plan.maxPanelSide, Math.round(POSTER_WIDTH * QR_PANEL_MAX_WIDTH_RATIO));
  assert.equal(plan.moduleSize, Math.floor(
    (plan.maxPanelSide - plan.borderWidth * 2) / plan.totalModuleCount,
  ));
  assert.equal(plan.qrSize, plan.totalModuleCount * plan.moduleSize);
  assert.equal(plan.panelSide, plan.qrSize + plan.borderWidth * 2);
  assert.ok(plan.panelSide <= plan.maxPanelSide);
  assert.ok(Math.abs(panel.x + panel.width / 2 - POSTER_WIDTH / 2) <= 0.5);
  assert.ok(Math.abs(panel.y + panel.height / 2 - POSTER_HEIGHT * QR_PANEL_CENTER_Y_RATIO) <= 0.5);
  assert.equal(plan.logoWidth, plan.moduleCount * plan.moduleSize * QR_LOGO_WIDTH_RATIO);
  assert.equal(plan.logoCircleSize, plan.logoWidth * (1 + QR_LOGO_PADDING_RATIO * 2));
});

test('website label fits below the QR panel without overlapping the poster footer', () => {
  const plan = createQrRenderPlan('https://the11cafe.vercel.app/customer/qr-token-table-01', POSTER_WIDTH);
  const panel = calculatePosterQrPanel(POSTER_WIDTH, POSTER_HEIGHT, plan);
  const label = calculateWebsiteLabelBox(POSTER_WIDTH, POSTER_HEIGHT, panel);

  assert.equal(POSTER_WEBSITE_URL, 'https://the11.cafe/');
  assert.ok(label.y >= panel.y + panel.height);
  assert.ok(label.x >= 0);
  assert.ok(label.x + label.width <= POSTER_WIDTH);
  assert.ok(label.y + label.height < POSTER_HEIGHT * 0.795);
});

test('QR poster rejects missing URLs and invalid poster dimensions', () => {
  assert.throws(() => createQrRenderPlan('', POSTER_WIDTH), /URL is missing/);
  assert.throws(() => createQrRenderPlan('https://cafe.test/customer/t1', 0), /width must be positive/);
  assert.throws(() => calculatePosterQrPanel(0, POSTER_HEIGHT, {panelSide: 1400}), /fit the QR panel/);
});

test('generated poster QR decodes at full size and 800px width for three tables', async () => {
  const urls = [
    'https://the11cafe.vercel.app/customer/qr-token-table-01',
    'https://the11cafe.vercel.app/customer/qr-token-table-02',
    'https://the11cafe.vercel.app/customer/qr-token-table-03',
  ];

  for (const url of urls) {
    const plan = createQrRenderPlan(url, POSTER_WIDTH);
    const qrImage = PNG.sync.read(await QRCode.toBuffer(url, plan.options));
    compositeLogo(qrImage, plan);
    const poster = createPoster(qrImage, plan);
    assert.equal(decodePng(poster), url);

    const downsizedPoster = resizeNearest(poster, 800);
    assert.equal(decodePng(downsizedPoster), url);
  }
});
