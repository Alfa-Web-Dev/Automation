import { callApi } from './api.js';

export const cloudBrands = {
  list: () => callApi('brands.list'),
  save: (brand) => callApi('brands.save', brand),
  remove: (id) => callApi('brands.delete', { id }),
};

export const cloudContent = {
  list: (brandId) => callApi('content.list', { brandId }),
  scan: () => callApi('content.scan'),
  assign: (itemId, brandId) => callApi('content.assign', { itemId, brandId }),
};
