export type GameModeId = 'heaven-hell' | 'zhuyin' | 'emoji' | 'keyword' | 'secret-santa' | 'anonymous-wishlist' | 'draw-wishlist';

export interface GameModeDefinition {
  id: GameModeId;
  title: string;
  subtitle: string;
  description: string;
  rules: string[];
  angle: number;
  object: string;
  mood: string;
}

export const TAU = Math.PI * 2;
export const STEP = TAU / 7;
export const normalizeYaw = (yaw: number) => ((yaw % TAU) + TAU) % TAU;

const definitions: Omit<GameModeDefinition, 'angle'>[] = [
  { id: 'heaven-hell', title: '天堂地獄', subtitle: '一半是心意，一半是驚喜。', object: '天使與小惡魔禮盒', mood: '適合愛玩、愛笑的你們', description: '精心準備的好禮，還是讓全場笑翻的搞怪禮物？把兩種心意放進同一場交換，讓期待多一點未知。', rules: ['每人準備一份好禮物與一份搞怪禮物。', '事先約定禮物預算與搞怪界線。', '搖動手機抽出兩個編號，開箱日由房主叫號。'] },
  { id: 'zhuyin', title: '注音猜謎', subtitle: '幾個注音，藏著一整份願望。', object: '木製注音積木', mood: '適合默契十足的朋友', description: '把願望變成注音縮寫，讓送禮的人猜猜你的小心思。ㄅ、ㄨ、ㄅ，會是保溫杯嗎？', rules: ['收禮者用注音縮寫描述想要的禮物。', '送禮者依線索猜測並準備禮物。', '交換時揭曉願望，也可以一起猜猜誰送的。'] },
  { id: 'emoji', title: 'Emoji 猜謎', subtitle: '不用說出口，也能心意相通。', object: '表情雪人與木牌', mood: '適合腦洞大開的你們', description: '用幾個表情符號寫下願望，一起解讀那些可愛、抽象又有點難猜的暗示。', rules: ['收禮者使用 Emoji 提供願望線索。', '送禮者解讀符號，為指定對象準備禮物。', '收禮前保留送禮者身分，交換時一起解謎。'] },
  { id: 'keyword', title: '關鍵字猜謎', subtitle: '三個線索，一份剛剛好的心意。', object: '路牌與放大鏡', mood: '適合喜歡推理的夥伴', description: '溫暖、隨身、每天用。三個關鍵字能說出多少願望？化身小偵探，找出那份剛好的禮物。', rules: ['收禮者提供三個描述願望的關鍵字。', '送禮者依關鍵字推理，為指定對象準備。', '開箱時依序公布送禮人、收禮人和線索。'] },
  { id: 'secret-santa', title: '小天使小主人', subtitle: '悄悄守護，偷偷準備。', object: '聖誕老人與密封信', mood: '適合想用心認識彼此的你們', description: '成為某個人的秘密小天使，觀察他的小喜好，準備一份讓他感覺被記住的心意。', rules: ['秘密分配每個人的指定送禮對象。', '小天使為自己的小主人準備禮物。', '小主人事前不知道小天使是誰，保留揭曉驚喜。'] },
  { id: 'anonymous-wishlist', title: '匿名願望池', subtitle: '把願望寄出，讓驚喜回信。', object: '聖誕願望郵筒', mood: '適合實用派與觀察高手', description: '把你的願望投進聖誕郵筒。拆開任務信，從大家的匿名願望裡挑一份適合對方的驚喜。', rules: ['填寫商品名稱，也可以附上商品連結。', '拆信查看送禮對象，點有箭頭的卡片就能前往商品頁。', '開箱時只公布誰送給誰。'] },
  { id: 'draw-wishlist', title: '你畫我猜', subtitle: '畫得像不像，心意都一樣。', object: '願望畫架與調色盤', mood: '適合天馬行空的藝術家', description: '用一張畫代替願望清單。神還原也好，靈魂畫作也好，每一筆都讓交換禮物更有故事。', rules: ['收禮者畫出自己想要的禮物。', '送禮者根據畫作猜測，為指定對象準備。', '開箱時對照畫作，揭曉送禮與收禮的人。'] },
];

export const gameModes: GameModeDefinition[] = definitions.map((mode, i) => ({ ...mode, angle: i * STEP }));
export const getMode = (id: GameModeId) => gameModes.find(mode => mode.id === id)!;
