import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const packages = path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules');

// Only the folders the board needs, so the rest of node_modules isn't served
export const vendorAssets = express.Router();
vendorAssets.use('/bootstrap', express.static(path.join(packages, 'bootstrap', 'dist', 'css')));
vendorAssets.use('/knockout', express.static(path.join(packages, 'knockout', 'build', 'output')));
vendorAssets.use('/luxon', express.static(path.join(packages, 'luxon', 'build', 'global')));
vendorAssets.use('/nunito-sans', express.static(path.join(packages, '@fontsource', 'nunito-sans')));
