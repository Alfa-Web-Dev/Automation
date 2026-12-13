import { useState } from 'react';
import Avatar from './Avatar.jsx';
import { PLATFORMS } from '../data/platforms.js';

// A rough picture of how the post will read. Not pixel-exact: each platform styles posts its own way.
export default function PostPreview({ draft: d, brand }) {
  const lim = PLATFORMS[d.platform];
  const [open, setOpen] = useState(false);
  const long = d.caption.length > 220 || d.caption.split('\n').length > 4;
  return (
    <div className={'preview ' + d.platform}>
      <div className="pv-head">
        <Avatar brand={brand || { name: '?' }} size={32} />
        <div>
          <div className="pv-name">{brand?.name || 'Unknown brand'}</div>
          <div className="pv-sub">{lim.label} preview</div>
        </div>
      </div>
      {d.title && <div className="pv-title">{d.title}</div>}
      <div className={'pv-text' + (open || !long ? '' : ' clamp')}>{d.caption}</div>
      {long && <button type="button" className="linkbtn" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}
      {d.hashtags.length > 0 && <div className="pv-tags">{d.hashtags.join(' ')}</div>}
      <div className="pv-count">{d.caption.length} of {lim.caption} characters{lim.title ? ` · title ${d.title.length} of ${lim.title}` : ''}</div>
    </div>
  );
}
