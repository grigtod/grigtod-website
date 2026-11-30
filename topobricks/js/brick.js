import { generate } from './generation.js';

export const buildBrick = (image, colorImage, settings, inventory) => generate('brick', image, colorImage, settings, inventory);
