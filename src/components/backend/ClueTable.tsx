import type { ReactNode } from 'react';
import { ArrowUpRight, Gift } from 'lucide-react';
import { productLink } from '../../../shared/productLink';
import type { TargetClue, WishlistItem } from '../../types/game.types';
import { MediaImage } from './MediaImage';

interface Props {
  roomId: string;
  clue: TargetClue;
  items?: WishlistItem[];
  drawing?: ReactNode;
}

export function ClueTable({ roomId, clue, items = [], drawing }: Props) {
  switch (clue.mode) {
    case 'zhuyin':
    case 'emoji': {
      const symbols = clue.mode === 'zhuyin' ? clue.symbols : clue.emojis;
      return <div className="letter-symbols">
        <strong>{symbols.join(' ')}</strong>
        {clue.hint && <p>{clue.hint}</p>}
      </div>;
    }
    case 'keyword':
      return <div className="letter-keywords">{clue.keywords.map(word => <strong key={word}>{word}</strong>)}</div>;
    case 'draw-wishlist':
      return <div className="letter-drawing">{drawing ?? <MediaImage key={clue.image_asset_id} roomId={roomId}
        assetId={clue.image_asset_id} alt="願望畫作"/>}</div>;
    case 'secret-santa': {
      const lines = [
        ['興趣', clue.interests.join('、')], ['喜歡', clue.preferred_categories.join('、')],
        ['避開', clue.avoid_items.join('、')], ['給你的話', clue.note],
      ].filter(([, value]) => value);
      return lines.length ? <dl className="letter-preferences">{lines.map(([key, value]) =>
        <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        : <p>你是他的小天使。悄悄觀察他的喜好，為他準備一份驚喜。</p>;
    }
    case 'anonymous-wishlist':
      return <ul className="letter-wishes" aria-label="匿名願望池">{items.map(item => {
        const href = productLink(item.product_url);
        const content = <>
          <Gift aria-hidden="true" className="wish-ribbon" size={21} strokeWidth={1.6}/>
          <strong>{item.product_name}</strong>
        </>;
        return <li key={item.id}>
          {href ? <a className="wish-card" href={href} target="_blank" rel="noopener noreferrer"
            title="在新分頁開啟商品連結">
            {content}<ArrowUpRight aria-hidden="true" size={21}/>
          </a> : <div className="wish-card">{content}</div>}
        </li>;
      })}</ul>;
  }
}
