// The ONLY place that decides where brands are stored:
//  - Google Sheets, when src/config.js is filled in
//  - this device, otherwise
import { cloudEnabled } from '../auth.js';
import { cloudBrands } from './cloudRepo.js';
import * as local from './localBrandRepo.js';

export const listBrands = () => (cloudEnabled() ? cloudBrands.list() : local.listBrands());
export const saveBrand = (b) => (cloudEnabled() ? cloudBrands.save(b) : local.saveBrand(b));
export const deleteBrand = (id) => (cloudEnabled() ? cloudBrands.remove(id) : local.deleteBrand(id));

export async function exportBackup() {
  const brands = await listBrands();
  return JSON.stringify({ app: 'BrandPilot', exportedAt: new Date().toISOString(), brands }, null, 2);
}
