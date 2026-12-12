// Shows the brand logo, or a coloured letter when there is no logo.
export default function Avatar({ brand, size = 44 }) {
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (brand.logo) {
    return <img className="avatar" style={style} src={brand.logo} alt="" />;
  }
  let h = 0;
  for (const ch of brand.name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div className="avatar letter" style={{ ...style, background: `hsl(${h} 55% 45%)` }} aria-hidden="true">
      {brand.name.charAt(0).toUpperCase()}
    </div>
  );
}
