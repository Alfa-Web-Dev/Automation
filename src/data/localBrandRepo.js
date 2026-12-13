// Local mode: brands saved in this device's browser storage.
// Used until the Google backend is configured (see src/config.js).

import { removeDraftsOfBrand } from './localDraftRepo.js';

const KEY = 'brandpilot.brands.v1';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

const newId = () => 'brand_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function listBrands() {
  return read();
}

// Creates a brand, or updates it when input.id matches an existing brand.
export async function saveBrand(input) {
  const all = read();
  const now = new Date().toISOString();
  const found = input.id ? all.find((b) => b.id === input.id) : null;
  let brand;
  let next;
  if (found) {
    brand = { ...found, ...input, updatedAt: now };
    next = all.map((b) => (b.id === found.id ? brand : b));
  } else {
    brand = { ...input, id: newId(), createdAt: now, updatedAt: now };
    next = [...all, brand];
  }
  if (!write(next)) throw new Error('Could not save. Browser storage may be full or blocked.');
  return brand;
}

export async function deleteBrand(id) {
  const next = read().filter((b) => b.id !== id);
  if (!write(next)) throw new Error('Could not delete. Browser storage may be blocked.');
  removeDraftsOfBrand(id); // a brand's drafts never outlive it
}

export async function exportBackup() {
  return JSON.stringify({ app: 'BrandPilot', exportedAt: new Date().toISOString(), brands: read() }, null, 2);
}

// Used by Settings to offer moving local brands to the Google backend.
export function readLocalBrands() {
  return read();
}
