/* Shared browser launcher.
   The build sandbox ships a pre-installed Chromium at a fixed path; a CI
   runner uses whatever Playwright downloaded. Prefer the pinned binary when it
   is actually there, and otherwise let Playwright resolve its own. */
const fs = require('fs');
const { chromium } = require('playwright');

const PINNED = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium';

async function launch(opts) {
  const options = Object.assign({ args: ['--no-sandbox', '--disable-dev-shm-usage'] }, opts || {});
  if (fs.existsSync(PINNED)) options.executablePath = PINNED;
  return chromium.launch(options);
}

module.exports = { launch, chromium };
