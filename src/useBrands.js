import { useCallback, useEffect, useState } from 'react';
import { listBrands, saveBrand, deleteBrand } from './data/brandRepo.js';

export default function useBrands() {
  const [brands, setBrands] = useState([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    listBrands().then((b) => {
      setBrands(b);
      setLoaded(true);
    });
  }, []);

  const save = useCallback(async (input) => {
    const brand = await saveBrand(input);
    setBrands(await listBrands());
    return brand;
  }, []);

  const remove = useCallback(async (id) => {
    await deleteBrand(id);
    setBrands(await listBrands());
  }, []);

  return { brands, loaded, save, remove };
}
