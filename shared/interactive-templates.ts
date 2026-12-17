import { autoLayoutStoryNodes } from './interactive-engine.ts';
import { INTERACTIVE_SCHEMA_VERSION } from './interactive-types.ts';
import type {
  InteractiveStoryDocument, InteractiveTemplateMeta, StoryAspectRatio, StoryChoice,
  StoryEffect, StoryEndingKind, StoryNode,
} from './interactive-types.ts';

export const INTERACTIVE_TEMPLATES: InteractiveTemplateMeta[] = [
  {
    id: 'midnight-station', title: '午夜末班车', subtitle: '零点过后，所有列车都开往昨天。',
    description: '失踪十年的妹妹站在雨里，递来一张只有去程的车票。你有一班车的时间，弄清当年的真相。',
    aspectRatio: '16:9', nodeCount: 12, endingCount: 3, tags: ['悬疑', '信任度', '隐藏结局', '角色操控'], featured: true,
  },
  {
    id: 'palace-reborn-vertical', title: '金銮惊变', subtitle: '重回赐死那一夜，离落印还剩八秒。',
    description: '御前有人换了遗诏。是当庭夺印，还是让执笔人亲口说出幕后主使？',
    aspectRatio: '9:16', nodeCount: 6, endingCount: 2, tags: ['重生', '宫廷', '限时抉择'],
  },
  {
    id: 'neon-rain-drama', title: '霓虹雨夜：芯片抉择', subtitle: '雨夜深巷捡到发光记忆芯片，30秒内决定它的去向。',
    description: '基于 OpenTV 真实 AI 短剧实拍视频构建的 9:16 竖屏互动短剧样片，体验经典短剧按钮抉择与多结局分支。',
    aspectRatio: '9:16', nodeCount: 6, endingCount: 2, tags: ['AI实拍视频', '短剧模式', '赛博悬疑'],
  },
];

function frame(width: number, height: number, sky: string, light: string, art: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".58" stop-color="${light}"/><stop offset="1" stop-color="#090e21"/></linearGradient>
      <radialGradient id="glow"><stop stop-color="#fff6cb" stop-opacity=".9"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
      <linearGradient id="shade" x2="0" y2="1"><stop stop-color="#060a19" stop-opacity=".1"/><stop offset=".6" stop-color="#060a19" stop-opacity="0"/><stop offset="1" stop-color="#050812" stop-opacity=".96"/></linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>${art}
    <rect width="100%" height="100%" fill="url(#shade)"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function repeat(count: number, draw: (index: number) => string) {
  return Array.from({ length: count }, (_, index) => draw(index)).join('');
}

function stationFrame(shot: number) {
  const dawn = shot === 10;
  const red = shot === 12 || shot === 9;
  const lamp = red ? '#ff6b50' : dawn ? '#ffd39a' : '#a3f5ff';
  const train = shot >= 6;
  const focus = [0, 307, 675, 390, 328, 410, 732, 490, 812, 894, 540, 390, 680][shot];
  const zoom = [2, 7, 8, 12].includes(shot) ? 1.35 : 1;
  return frame(1280, 720, red ? '#260d24' : dawn ? '#67547f' : '#091634', red ? '#a33848' : dawn ? '#ffbd87' : '#326b85', `
    <circle cx="${focus}" cy="312" r="396" fill="url(#glow)"/>
    <circle cx="${focus}" cy="231" r="${dawn ? 114 : 52}" fill="#ffefc5" opacity=".65"/>
    ${repeat(22, index => `<rect x="${index * 61}" y="${250 + index * 43 % 120}" width="64" height="210" fill="#132442" opacity=".58"/>`)}
    <path fill="#0a142c" d="M0 425H1280V720H0Z"/>
    <path fill="#26435c" d="M0 430H630L1120 720H0Z"/>
    <path d="M0 720L602 426M1250 720L689 426M816 720L638 426" stroke="${lamp}" stroke-width="5" opacity=".6"/>
    ${repeat(12, index => `<path d="M0 ${430 + index * index * 2}h1280" stroke="#7fd6ed" opacity=".18"/>`)}
    ${train ? `<g transform="translate(${(shot % 4) * 74} 0)">
      <path fill="#0b2036" stroke="#55869c" stroke-width="4" d="M524 388L587 238Q609 207 666 204L1280 141V480L524 432Z"/>
      <path d="M553 355L601 249H737V355Z" fill="${lamp}" opacity=".69"/>
      ${repeat(7, index => `<rect x="${775 + index * 85}" y="${240 - index * 6}" width="61" height="${110 + index * 6}" rx="5" fill="${index % 3 ? lamp : '#23394f'}" opacity=".62"/>`)}
      <path d="M535 386L1280 384" stroke="#ee5945" stroke-width="14"/>
      <circle cx="586" cy="405" r="98" fill="url(#glow)"/><circle cx="586" cy="405" r="13" fill="#fff6d9"/>
    </g>` : ''}
    <path d="M0 0H1280V52L653 183L0 114Z" fill="#09152b"/>
    <path d="M0 114L653 183L1280 52M0 48L653 183L982 0" fill="none" stroke="#5a8394" stroke-width="5"/>
    ${repeat(4, index => `<g transform="translate(${64 + index * 135} ${110 + index * 16}) scale(${1 - index * .15})">
      <rect x="-16" width="32" height="481" fill="#0a172c"/><path d="M0 105L108 6H-97L0 105" fill="none" stroke="#0a172c" stroke-width="16"/>
      <path d="M29 22h83" stroke="${lamp}" stroke-width="8"/><circle cx="65" cy="26" r="78" fill="url(#glow)" opacity=".55"/>
    </g>`)}
    <g transform="translate(1028 125)"><path d="M0 -86V0" stroke="#0b1427" stroke-width="8"/><rect x="-107" width="214" height="68" rx="4" fill="#081223" stroke="#59869a" stroke-width="3"/>
      <text x="0" y="47" text-anchor="middle" fill="#ffae6d" font-size="38" letter-spacing="8" font-family="monospace">${dawn ? '05:40' : shot < 6 ? '23:59' : '00:00'}</text></g>
    ${shot === 1 ? `<path d="M900 505V291H1096V505" stroke="#0a172c" stroke-width="34" fill="none"/>
      <path d="M900 505V291H1096V505M948 391H1048M1014 357L1048 391L1014 425" stroke="${lamp}" stroke-width="6" fill="none"/>` : ''}
    ${shot === 2 ? `<path d="M200 510V445H422V510M176 433H446M186 396H436" fill="none" stroke="#10172b" stroke-width="20"/>
      <circle cx="307" cy="497" r="65" fill="url(#glow)"/><g stroke="#ffdf82" stroke-width="6" fill="none">
        <circle cx="287" cy="497" r="12"/><path d="M299 497H340V510M326 497V507"/></g>` : ''}
    <g transform="translate(${focus} 568) scale(${zoom})">
      <ellipse cy="7" rx="114" ry="11" fill="#070e22" opacity=".8"/>
      <path d="M-19 -31L-29 2H-7L0 -36L8 2H29L18 -46Z" fill="#070f20"/>
      <path d="M-37 -149Q-48 -224 0 -220Q43 -218 32 -153L67 -40Q25 -19 -66 -36Z" fill="#091021" stroke="${lamp}" stroke-width="2"/>
      <path d="M-31 -163Q2 -142 39 -162L102 -130L48 -137Q6 -127 -32 -149Z" fill="#ec584a"/>
      <path d="M19 -265V-108" stroke="#211327" stroke-width="5"/>
      <path d="M-125 -215Q8 -342 152 -215Q74 -231 -125 -215" fill="#ad2e3b"/>
      <path d="M-60 -220Q12 -338 87 -220Q28 -227 -60 -220" fill="#ee5244"/>
    </g>
    ${dawn ? '' : repeat(98, index => `<path d="M${index * 223 % 1340} ${index * 157 % 712}l-10 31" stroke="#b4d9eb" stroke-width="${index % 3 + 1}" opacity=".24"/>`)}
    ${shot === 4 || shot === 8 ? `<g transform="translate(620 309) rotate(38)" stroke="#ffdf82" fill="none" stroke-width="16">
      <circle r="122" fill="url(#glow)" stroke="none"/><circle r="35"/><path d="M0 36V170H42M0 131H29"/></g>` : ''}`);
}

function neonFrame(shot: number) {
  const accent = shot === 6 ? '#ff575e' : shot === 5 ? '#71ffb9' : '#59faff';
  const scale = [0, .65, 1.1, .82, 1, .76, 1.24][shot];
  return frame(720, 1280, '#120e31', shot === 6 ? '#b91444' : '#3f378e', `
    <circle cx="360" cy="616" r="350" fill="url(#glow)"/>
    ${[-1, 1].map(side => `<g transform="translate(360 0) scale(${side} 1)">
      <path d="M68 688V350L178 277V128L360 0V976Z" fill="#100e28"/>
      ${repeat(5, index => `<path d="M${90 + index * 58} ${410 - index * 60}v218" stroke="${side > 0 ? accent : '#ff489d'}" stroke-width="${5 + index * 3}"/>`)}
      <path d="M66 694L360 1020M102 743L297 1210" stroke="${side > 0 ? accent : '#ff489d'}" stroke-width="9" opacity=".7"/>
    </g>`).join('')}
    ${repeat(78, index => `<path d="M${index * 107 % 760} ${(index * 191 + shot * 59) % 1200}l-12 51" stroke="#bbeaff" stroke-width="3" opacity=".36"/>`)}
    <ellipse cx="360" cy="886" rx="226" ry="42" stroke="${accent}" stroke-width="4" fill="none"/>
    <g transform="translate(360 ${shot === 1 ? 830 : 595}) rotate(${shot * 11 - 36}) scale(${scale})" stroke="${accent}" stroke-width="7">
      <circle r="210" fill="url(#glow)" stroke="none"/>
      ${repeat(4, index => `<path transform="rotate(${index * 90})" d="M-60 80v35M-30 80v35M0 80v35M30 80v35M60 80v35"/>`)}
      <rect x="-82" y="-82" width="164" height="164" rx="16" fill="#141534"/>
      <rect x="-47" y="-47" width="94" height="94" rx="8" fill="${accent}" fill-opacity=".4"/>
    </g>`);
}

function palaceFrame(shot: number) {
  const gold = shot === 5;
  const night = shot === 6;
  const scale = [0, 1, 1.22, .83, 1.38, .94, .78][shot];
  return frame(720, 1280, night ? '#10142c' : '#42172d', gold ? '#efb65b' : night ? '#5f5d80' : '#ce6150', `
    <circle cx="${shot % 2 ? 420 : 270}" cy="392" r="345" fill="url(#glow)"/>
    <circle cx="${shot % 2 ? 420 : 270}" cy="392" r="177" fill="#ffe3a5" opacity=".82"/>
    <path d="M0 706L360 529L720 706V1280H0Z" fill="#47182c"/>
    ${repeat(3, index => `<g transform="translate(360 ${392 + index * 114}) scale(${.55 + index * .25})">
      <rect x="-265" width="530" height="205" fill="#631c29"/>
      ${repeat(11, column => `<rect x="${column * 48 - 252}" y="25" width="26" height="100" fill="#fbb966" opacity=".65"/>`)}
      <path d="M-394 -68Q-309 4 0 -119Q309 4 394 -68L314 12H-314Z" fill="#211528" stroke="#ffca77" stroke-width="5"/>
    </g>`)}
    ${[-1, 1].map(side => `<g transform="translate(360 0) scale(${side} 1)">
      <path d="M241 0H360V1280H252Z" fill="#420f1b"/><path d="M260 0V1100M322 0V1100" stroke="#b74836" stroke-width="10"/>
      <path d="M0 0Q211 104 257 419L360 569V0Z" fill="#770f27"/><path d="M0 0Q211 104 257 419" fill="none" stroke="#ffbb69" stroke-width="9"/>
      <path d="M198 0V384" stroke="#dda15a" stroke-width="4"/><ellipse cx="198" cy="298" rx="45" ry="70" fill="#bd2935"/>
      <circle cx="198" cy="298" r="95" fill="url(#glow)"/><path d="M168 231h60M168 365h60" stroke="#512132" stroke-width="12"/>
    </g>`).join('')}
    <path d="M0 838H720V1280H0Z" fill="#240f22"/>
    ${repeat(8, index => `<path d="M0 ${850 + index * index * 8}h720" stroke="#b45c44" stroke-width="5"/>`)}
    <g transform="translate(360 610) scale(${scale})">
      <path d="M-73 38Q-99 -97 -55 -101Q-69 -150 0 -140Q70 -150 55 -101Q99 -97 73 38L128 280H-128Z" fill="#1b1021"/>
      <path d="M-74 -89L-112 -162L-37 -120L0 -195L37 -120L112 -162L74 -89Q0 -70 -74 -89" fill="#d08c3e" stroke="#ffda86" stroke-width="5"/>
      ${repeat(9, index => `<path d="M${index * 21 - 84} -108v${59 + Math.abs(index - 4) * 21}" stroke="#ffd27d" stroke-width="3" stroke-dasharray="4 5"/>`)}
      <path d="M-55 35L-166 91L-250 404L-106 321L-171 623H171L106 321L250 404L166 91L55 35Q0 144 -55 35" fill="${gold ? '#b67228' : night ? '#34213b' : '#951832'}" stroke="#ffd185" stroke-width="5"/>
      <path d="M-166 95Q0 230 166 95M-121 285Q0 251 121 285M-87 48L0 160L87 48" stroke="#f2b45b" stroke-width="12" fill="none"/>
      <circle cy="164" r="23" fill="#60aea0" stroke="#ffd36d" stroke-width="7"/>
    </g>
    ${repeat(50, index => `<ellipse cx="${index * 151 % 720}" cy="${(index * 263 + shot * 41) % 1110}" rx="3" ry="6" fill="#ffd88a" opacity=".64"/>`)}`);
}

type StoryOptions = { projectId: string; storyId?: string; title?: string; sourceCanvasId?: string };

export function createBlankStory(opts: StoryOptions & { aspectRatio?: StoryAspectRatio }): InteractiveStoryDocument {
  const now = new Date().toISOString();
  const startNodeId = 'scene-1';
  return {
    schemaVersion: INTERACTIVE_SCHEMA_VERSION, storyVersion: 1, id: opts.storyId ?? `story-${crypto.randomUUID()}`,
    projectId: opts.projectId, sourceCanvasId: opts.sourceCanvasId, sourceKind: 'blank',
    title: opts.title ?? '未命名互动影游', aspectRatio: opts.aspectRatio ?? '16:9', createdAt: now, updatedAt: now,
    startNodeId, variables: [], nodes: [{
      id: startNodeId, code: '01', title: '开场', role: 'main', position: { x: 64, y: 64 },
      media: { kind: 'placeholder', durationMs: 8000 }, events: [], choices: [],
    }],
  };
}

function scene(shot: number, id: string, title: string, dialogue: string, url: string, extra: Partial<StoryNode>): StoryNode {
  return {
    id, code: String(shot).padStart(2, '0'), title, dialogue, summary: dialogue, role: 'main',
    position: { x: 0, y: 0 }, media: { kind: 'storyboard', url, posterUrl: url, durationMs: 8000, placeholderConfirmed: true },
    choices: [], events: [], ...extra,
  };
}

function option(id: string, label: string, targetNodeId: string, ...effects: StoryEffect[]): StoryChoice {
  return { id, label, targetNodeId, effects };
}

function ending(id: string, title: string, kind: StoryEndingKind, summary: string): Partial<StoryNode> {
  return { role: 'ending', ending: { id, title, kind, summary } };
}

function midnight(): StoryNode[] {
  const shared = stationFrame(3);
  const trust = { variableId: 'trust', op: 'add', value: 1 } as const;
  const nodes = [
    scene(1, 'platform', '雨夜来客', '「哥，你来晚了十年。」红伞下的女孩，还是走失那年的模样。', stationFrame(1), {
      branchInteraction: {
        mode: 'character_walk', promptText: 'WASD / 方向键 或 点击月台，移动红伞旅人走近目标做出选择',
        actor: { name: '旅人', avatarStyle: 'umbrella_traveler', startX: 50, startY: 82, speedPctPerSec: 38 },
        zones: [
          { choiceId: 'believe', xPct: 24, yPct: 54, radiusPct: 12, icon: 'person', hint: '走近雨中的红伞' },
          { choiceId: 'doubt', xPct: 78, yPct: 54, radiusPct: 12, icon: 'door', hint: '走向检票口上车' },
        ], confirmDwellMs: 600, allowButtonFallback: true,
      },
      choiceTrigger: { mode: 'at_end' }, choices: [
        option('believe', '叫出她的小名', 'ticket', trust), option('doubt', '避开她，独自上车', 'alone'),
      ],
    }),
    scene(2, 'ticket', '一张旧车票', '她攥紧你的手。「那晚你把东西藏在站里，还记得吗？」', stationFrame(2), {
      branchInteraction: {
        mode: 'scene_hotspots', promptText: '点击长椅下的金光，或牵住红伞下的她',
        zones: [
          { choiceId: 'search', xPct: 24, yPct: 69, icon: 'key', hint: '查看长椅下的金光' },
          { choiceId: 'promise', xPct: 53, yPct: 34, icon: 'person', hint: '向她许下承诺' },
        ],
      },
      role: 'branch', choiceTrigger: { mode: 'at_end' }, choices: [
        option('search', '去长椅下找找', 'key'), option('promise', '答应这次绝不松手', 'promise', trust),
      ],
    }),
    scene(3, 'alone', '空无一人', '玻璃倒影里只有一把红伞。车门合上，你听见有人喊你的名字。', shared,
      { role: 'branch', nextNodeId: 'arrival' }),
    scene(4, 'key', '刻着日期的钥匙', '长椅下有一把铜钥匙，齿纹正好嵌进车票的缺角。', stationFrame(4), {
      role: 'branch', nextNodeId: 'arrival', events: [{ id: 'collect', kind: 'variable_adjust', triggerAtMs: 6000,
        label: '找到密钥', effects: [{ variableId: 'found_key', op: 'set', value: true }] }],
    }),
    scene(5, 'promise', '拉钩', '「这次算数吗？」你伸出小指。十年前的广播又响了。', shared,
      { role: 'branch', nextNodeId: 'arrival' }),
    scene(6, 'arrival', '第十三站', '列车停在废弃的站台。广播里，是十年前的你在求救。', stationFrame(6),
      { role: 'converge', nextNodeId: 'signal' }),
    scene(7, 'signal', '最后的信号', '「还来得及。」她指着驾驶室。窗外，信号灯正一盏盏熄灭。', stationFrame(7), {
      branchInteraction: {
        mode: 'prop_drag', promptText: '将下方行动道具拖向列车控制台，决定是否拉下制动',
        dropTarget: { xPct: 52, yPct: 44, label: '列车制动控制台' },
        zones: [
          { choiceId: 'brake', xPct: 32, yPct: 80, icon: 'key', hint: '拉下紧急制动' },
          { choiceId: 'run', xPct: 68, yPct: 80, icon: 'signal', hint: '发出离车信号，跳下站台' },
        ],
      },
      choiceTrigger: { mode: 'at_time', triggerAtMs: 6000, pauseOnPrompt: true }, choices: [
        option('brake', '拉下紧急制动', 'lock'), option('run', '跳下站台', 'tunnel'),
      ],
    }),
    scene(8, 'lock', '时间锁', '制动柄下有一道铜锁。她把手覆在你的手背上。', stationFrame(8), {
      role: 'branch', events: [{ id: 'gate', kind: 'condition_route', triggerAtMs: 4800, branches: [
        { id: 'together', label: '两人同行', targetNodeId: 'sunrise', condition: { mode: 'all', clauses: [
          { variableId: 'trust', op: 'gte', value: 1 }, { variableId: 'found_key', op: 'eq', value: true },
        ] } },
        { id: 'farewell', label: '错过的约定', isFallback: true, targetNodeId: 'morning' },
      ] }],
    }),
    scene(9, 'tunnel', '逆行', '你沿着铁轨狂奔。身后的车头灯越来越近。', stationFrame(9), { role: 'branch', nextNodeId: 'loop' }),
    scene(10, 'sunrise', '一起回家', '锁开了。晨光里，她长成了二十岁的模样。', stationFrame(10),
      ending('true', '一起回家', 'true', '十年后的第一班车，载着两个人回家。')),
    scene(11, 'morning', '空座', '你在始发站醒来。邻座放着一把折好的红伞。', stationFrame(11),
      ending('normal', '空座', 'neutral', '你回到了今天，她留在了昨天。')),
    scene(12, 'loop', '又是零点', '「哥，你来晚了十年。」同一场雨，又落了下来。', stationFrame(12),
      ending('bad', '又是零点', 'bad', '你成了下一个等待末班车的人。')),
  ];
  for (const node of nodes) if (node.media.url === shared) node.media.assetPath = shared;
  return nodes;
}

function palace(): StoryNode[] {
  const authority = { variableId: 'authority', op: 'add', value: 1 } as const;
  return [
    scene(1, 'edict', '重回殿前', '前世，这一印要了你的命。掌印太监再次抬起手。', palaceFrame(1), {
      choiceTrigger: { mode: 'at_time', triggerAtMs: 2400, countdownMs: 8000, timeoutChoiceId: 'wait', pauseOnPrompt: true },
      choices: [option('seize', '拦下玉玺', 'seal', authority), option('wait', '静观其变', 'ink')],
    }),
    scene(2, 'seal', '掌印', '「先帝从不用朱砂写诏。」群臣循声抬头。', palaceFrame(2), { role: 'branch', nextNodeId: 'trial' }),
    scene(3, 'ink', '墨迹', '袖中藏着半封真诏。执笔人却先一步跪倒。', palaceFrame(3), { role: 'branch', nextNodeId: 'trial' }),
    scene(4, 'trial', '金殿对质', '「娘娘，若臣供出主使，您可敢护臣一家？」', palaceFrame(4), {
      role: 'converge', choiceTrigger: { mode: 'at_end' },
      choices: [option('protect', '以凤印作保，请他作证', 'crown', authority), option('silence', '独自呈上残诏', 'exile')],
    }),
    scene(5, 'crown', '凤临天下', '证人指向摄政王。百官俯首，宫门在晨曦中打开。', palaceFrame(5),
      ending('crown', '凤临天下', 'good', '一诺换来铁证，凤印重归你手。')),
    scene(6, 'exile', '长门雪', '无人敢认这半封诏书。雪覆宫阶，你再一次听见宣判。', palaceFrame(6),
      ending('exile', '长门雪', 'bad', '孤证难立，你没能改写命运。')),
  ];
}

function neonRain(): StoryNode[] {
  function clip(shot: number, id: string, title: string, first: string, second: string, extra: Partial<StoryNode>) {
    const node = scene(shot, id, title, first + second, neonFrame(shot), extra);
    node.media.durationMs = 5000;
    node.subtitles = [
      { id: `${id}-1`, startMs: 150, endMs: 2300, text: first },
      { id: `${id}-2`, startMs: 2400, endMs: 4900, text: second },
    ];
    return node;
  }
  return [
    clip(1, 'alley', '雨巷微光', '积水里，一枚记忆芯片在闪。', '背面刻着失踪姐姐的工号。', {
      choiceTrigger: { mode: 'at_end' }, choices: [
        option('decrypt', '用姐姐的工号解密', 'memory', { variableId: 'decrypted', op: 'set', value: true }),
        option('contact', '拨通芯片上的回收热线', 'offer'),
      ],
    }),
    clip(2, 'memory', '最后的录音', '「他们在黑市倒卖记忆。」', '「把名单发到全城公屏！」', { role: 'branch', nextNodeId: 'relay' }),
    clip(3, 'offer', '回收热线', '「想再见到姐姐吗？」', '「把芯片插进巷口的终端。」', { role: 'branch', nextNodeId: 'relay' }),
    clip(4, 'relay', '最后三十秒', '终端亮起，回收程序已启动。', '三十秒后，原件将被抹除。', {
      role: 'converge', choiceTrigger: { mode: 'at_end', countdownMs: 30000, timeoutChoiceId: 'sell' },
      choices: [
        { ...option('upload', '向全城上传名单', 'broadcast'), lockedMode: 'disabled', lockedHint: '需要先用工号解密芯片',
          condition: { mode: 'all', clauses: [{ variableId: 'decrypted', op: 'eq', value: true }] } },
        option('sell', '交给回收站，换姐姐的下落', 'trap'),
      ],
    }),
    clip(5, 'broadcast', '真相上传', '每一块霓虹屏都亮出了名单。', '人群里，有人叫了我的小名。',
      ending('broadcast', '真相上传', 'good', '姐姐摘下兜帽。她终于能光明正大地回家了。')),
    clip(6, 'trap', '黑市陷阱', '「交易成功。下一件拍品……」', '屏幕上浮现出我的脸。',
      ending('trap', '黑市陷阱', 'bad', '芯片被清空，黑市挂出了你的整段记忆。')),
  ];
}

export function createStoryFromTemplate(templateId: string, opts: StoryOptions): InteractiveStoryDocument {
  const template = INTERACTIVE_TEMPLATES.find(item => item.id === templateId);
  if (!template) throw new Error(`未知互动影游模板 ${templateId}`);
  const station = templateId === 'midnight-station';
  const neon = templateId === 'neon-rain-drama';
  const nodes = station ? midnight() : neon ? neonRain() : palace();
  const startNodeId = nodes[0].id;
  return {
    ...createBlankStory({ ...opts, title: opts.title ?? template.title, aspectRatio: template.aspectRatio }),
    sourceKind: 'template', templateId, description: template.description, coverUrl: nodes[0].media.url,
    startNodeId, nodes: autoLayoutStoryNodes(nodes, startNodeId), defaultBranchMode: station ? 'character_walk' : 'drama_buttons',
    variables: station ? [
      { id: 'trust', name: '信任度', type: 'number', initialValue: 0, min: 0, max: 3, showInHud: true, hudLabel: '信任度' },
      { id: 'found_key', name: '密钥线索', type: 'boolean', initialValue: false, showInHud: true, hudLabel: '密钥线索' },
    ] : neon ? [
      { id: 'decrypted', name: '芯片解密', type: 'boolean', initialValue: false, showInHud: true, hudLabel: '芯片解密' },
    ] : [{ id: 'authority', name: '威望', type: 'number', initialValue: 0, min: 0, max: 2, showInHud: true, hudLabel: '威望' }],
  };
}
