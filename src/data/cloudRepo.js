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

export const cloudAi = {
  quota: () => callApi('ai.quota'),
  generate: (p) => callApi('ai.generate', p),
  list: (brandId) => callApi('drafts.list', { brandId }),
  update: (id, v) => callApi('drafts.update', { id, ...v }),
  remove: (id) => callApi('drafts.delete', { id }),
  retry: (p) => callApi('ai.retry', p),
  approve: (p) => callApi('approvals.set', p),
};
