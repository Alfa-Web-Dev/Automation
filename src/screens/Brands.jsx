import { brands } from '../data/placeholder.js';

export default function Brands() {
  return (
    <>
      <h1>Brands</h1>
      <p className="sub">Each website has its own accounts, content and schedule.</p>
      <div className="banner">Sample brands. Adding and editing real brands is Phase 2.</div>
      {brands.map((b) => (
        <div className="card" key={b.id}>
          <div className="title">{b.name}</div>
          <div className="meta">{b.niche}</div>
          <div className="meta">{b.url}</div>
        </div>
      ))}
    </>
  );
}
