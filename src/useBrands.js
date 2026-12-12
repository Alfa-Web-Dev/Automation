import { useCallback, useEffect, useState } from 'react';
import { listBrands, saveBrand, deleteBrand } from './data/brandRepo.js';

export default function useBrands() {
  const [brands, setBrands] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      setBrands(await listBrands());
      setError('');
    } catch (e) {
      setError(e.message || 'Could not load brands.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const save = useCallback(async (input) => {
    const brand = await saveBrand(input);
    await reload();
    return brand;
  }, [reload]);

  const remove = useCallback(async (id) => {
    await deleteBrand(id);
    await reload();
  }, [reload]);

  return { brands, loaded, error, reload, save, remove };
}
