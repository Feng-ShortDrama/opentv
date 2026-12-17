import { autoLayoutStoryNodes, getStoryEdges } from './interactive-engine.ts';
import { INTERACTIVE_SCHEMA_VERSION } from './interactive-types.ts';
import type {
  InteractiveStoryDocument, InteractiveTemplateMeta, StoryAspectRatio, StoryChoice,
  InteractiveTemplateTopology, StoryEffect, StoryEndingKind, StoryNode,
} from './interactive-types.ts';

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

function scene(shot: number, id: string, title: string, dialogue: string, url: string, extra: Partial<StoryNode> & { visualPrompt: string }): StoryNode {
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
      characterIds: ['traveler', 'sister'], visualPrompt: '雨夜月台广角，镜头贴着积水推近旅人背影，左侧妹妹撑红伞，右侧检票闸机泛青光，站钟停在午夜前。',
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
      characterIds: ['traveler', 'sister'], visualPrompt: '越肩近景，妹妹把褪色单程票塞进旅人掌心，焦点从红伞边缘的雨珠移向左下方长椅底的金光。',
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
    scene(3, 'alone', '空无一人', '玻璃倒影里只有一把红伞。车门合上，你听见有人喊你的名字。', shared, {
      characterIds: ['traveler'], visualPrompt: '空车厢里侧拍旅人贴近车窗，冷白顶灯逐排熄灭，黑玻璃只映出一把无人撑持的红伞。',
      role: 'branch', nextNodeId: 'arrival' }),
    scene(4, 'key', '刻着日期的钥匙', '长椅下有一把铜钥匙，齿纹正好嵌进车票的缺角。', stationFrame(4), {
      characterIds: ['traveler'], visualPrompt: '微距俯拍长椅下沾水的黄铜钥匙，指尖把齿纹对准车票缺角，列车头灯掠过锈蚀的日期。',
      role: 'branch', nextNodeId: 'arrival', events: [{ id: 'collect', kind: 'variable_adjust', triggerAtMs: 6000,
        label: '找到密钥', effects: [{ variableId: 'found_key', op: 'set', value: true }] }],
    }),
    scene(5, 'promise', '拉钩', '「这次算数吗？」你伸出小指。十年前的广播又响了。', shared, {
      characterIds: ['traveler', 'sister'], visualPrompt: '浅景深特写，兄妹两只小指在红伞下勾紧，远处的老式广播喇叭在冰蓝雨幕中逐渐清晰。',
      role: 'branch', nextNodeId: 'arrival' }),
    scene(6, 'arrival', '第十三站', '列车停在废弃的站台。广播里，是十年前的你在求救。', stationFrame(6), {
      characterIds: ['traveler'], visualPrompt: '沿车门滑轨缓慢横移，旅人走上杂草丛生的废站，月光穿过破损顶棚，扩音器在风里轻晃。',
      role: 'converge', nextNodeId: 'signal' }),
    scene(7, 'signal', '最后的信号', '「还来得及。」她指着驾驶室。窗外，信号灯正一盏盏熄灭。', stationFrame(7), {
      characterIds: ['traveler', 'sister'], visualPrompt: '驾驶室越肩镜头，妹妹指向中央的红色制动柄，挡风玻璃上雨线交错，远处信号灯依次熄灭。',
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
      characterIds: ['traveler', 'sister'], visualPrompt: '铜锁占满前景，妹妹用手覆住旅人颤动的手背，狭长的琥珀色光沿锁孔边缘慢慢转动。',
      role: 'branch', events: [{ id: 'gate', kind: 'condition_route', triggerAtMs: 4800, branches: [
        { id: 'together', label: '两人同行', targetNodeId: 'sunrise', condition: { mode: 'all', clauses: [
          { variableId: 'trust', op: 'gte', value: 1 }, { variableId: 'found_key', op: 'eq', value: true },
        ] } },
        { id: 'farewell', label: '错过的约定', isFallback: true, targetNodeId: 'morning' },
      ] }],
    }),
    scene(9, 'tunnel', '逆行', '你沿着铁轨狂奔。身后的车头灯越来越近。', stationFrame(9), {
      characterIds: ['traveler'], visualPrompt: '低机位跟拍旅人沿湿滑枕木狂奔，红围巾向后飞起，隧道尽头的车灯迅速膨胀成刺眼白光。',
      role: 'branch', nextNodeId: 'loop' }),
    scene(10, 'sunrise', '一起回家', '锁开了。晨光里，她长成了二十岁的模样。', stationFrame(10),
      { characterIds: ['traveler', 'sister'], visualPrompt: '暖金逆光下列车驶离，旅人与已长成二十岁的妹妹并肩走出站台，妹妹收起红伞，镜头缓缓升高。',
        ...ending('true', '一起回家', 'true', '十年后的第一班车，载着两个人回家。') }),
    scene(11, 'morning', '空座', '你在始发站醒来。邻座放着一把折好的红伞。', stationFrame(11),
      { characterIds: ['traveler'], visualPrompt: '清晨空车厢，侧逆光照出漂浮灰尘，旅人从靠窗座位惊醒，镜头下摇到邻座叠好的红伞。',
        ...ending('normal', '空座', 'neutral', '你回到了今天，她留在了昨天。') }),
    scene(12, 'loop', '又是零点', '「哥，你来晚了十年。」同一场雨，又落了下来。', stationFrame(12),
      { characterIds: ['traveler', 'sister'], visualPrompt: '重现开场月台构图，午夜红光渗进雨幕，旅人猛然回头，红伞下的妹妹再次伸出那张车票。',
        ...ending('bad', '又是零点', 'bad', '你成了下一个等待末班车的人。') }),
  ];
  for (const node of nodes) if (node.media.url === shared) node.media.assetPath = shared;
  return nodes;
}

function palace(): StoryNode[] {
  const authority = { variableId: 'authority', op: 'add', value: 1 } as const;
  return [
    scene(1, 'edict', '重回殿前', '前世，这一印要了你的命。掌印太监再次抬起手。', palaceFrame(1), {
      characterIds: ['empress', 'steward'], visualPrompt: '金殿中轴低机位仰拍，掌印太监悬起玉玺，前景皇后猛然睁眼，摇晃的灯火映亮金色垂珠。',
      choiceTrigger: { mode: 'at_time', triggerAtMs: 2400, countdownMs: 8000, timeoutChoiceId: 'wait', pauseOnPrompt: true },
      choices: [option('seize', '拦下玉玺', 'seal', authority), option('wait', '静观其变', 'ink')],
    }),
    scene(2, 'seal', '掌印', '「先帝从不用朱砂写诏。」群臣循声抬头。', palaceFrame(2), {
      characterIds: ['empress', 'steward'], visualPrompt: '斜侧近景，皇后朱红广袖掠过御案拦住掌印太监，玉玺停在朱砂诏书上方，烛光勾出手指轮廓。',
      role: 'branch', nextNodeId: 'trial' }),
    scene(3, 'ink', '墨迹', '袖中藏着半封真诏。执笔人却先一步跪倒。', palaceFrame(3), {
      characterIds: ['empress', 'scribe'], visualPrompt: '镜头从皇后袖中半截墨书拉远，青袍执笔人忽然跪下，乌木笔滚过映着宫灯的金砖。',
      role: 'branch', nextNodeId: 'trial' }),
    scene(4, 'trial', '金殿对质', '「娘娘，若臣供出主使，您可敢护臣一家？」', palaceFrame(4), {
      characterIds: ['empress', 'scribe'], visualPrompt: '竖屏双人构图，执笔人仰头望向御阶上的皇后，一束天光将二人相连，群臣隐没在暗红廊柱后。',
      role: 'converge', choiceTrigger: { mode: 'at_end' },
      choices: [option('protect', '以凤印作保，请他作证', 'crown', authority), option('silence', '独自呈上残诏', 'exile')],
    }),
    scene(5, 'crown', '凤临天下', '证人指向摄政王。百官俯首，宫门在晨曦中打开。', palaceFrame(5),
      { characterIds: ['empress', 'scribe'], visualPrompt: '执笔人抬手指向群臣，镜头升过俯首的百官，晨光从宫门涌入，皇后手中凤印泛起金芒。',
        ...ending('crown', '凤临天下', 'good', '一诺换来铁证，凤印重归你手。') }),
    scene(6, 'exile', '长门雪', '无人敢认这半封诏书。雪覆宫阶，你再一次听见宣判。', palaceFrame(6),
      { characterIds: ['empress'], visualPrompt: '雪夜长焦，皇后独立在层层宫阶下，半封残诏从袖口飘落，深紫宫墙吞没最后一点灯火。',
        ...ending('exile', '长门雪', 'bad', '孤证难立，你没能改写命运。') }),
  ];
}

function neonRain(): StoryNode[] {
  function clip(shot: number, id: string, title: string, first: string, second: string, extra: Partial<StoryNode> & { visualPrompt: string }) {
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
      characterIds: ['runner'], visualPrompt: '贴地微距，青色芯片在积水中脉冲闪烁，短发女孩蹲下将它翻面，玫红霓虹沿刻痕流过。',
      choiceTrigger: { mode: 'at_end' }, choices: [
        option('decrypt', '用姐姐的工号解密', 'memory', { variableId: 'decrypted', op: 'set', value: true }),
        option('contact', '拨通芯片上的回收热线', 'offer'),
      ],
    }),
    clip(2, 'memory', '最后的录音', '「他们在黑市倒卖记忆。」', '「把名单发到全城公屏！」', {
      characterIds: ['runner', 'hacker'], visualPrompt: '侧脸近景，女孩举起芯片，蓝色扫描线在雨雾中勾出姐姐戴兜帽的全息残影，画面边缘轻微失真。',
      role: 'branch', nextNodeId: 'relay' }),
    clip(3, 'offer', '回收热线', '「想再见到姐姐吗？」', '「把芯片插进巷口的终端。」', {
      characterIds: ['runner'], visualPrompt: '狭巷逆光，女孩按住银色耳机侧身回望，远处回收终端亮起一圈品红灯带，蒸汽横过镜头。',
      role: 'branch', nextNodeId: 'relay' }),
    clip(4, 'relay', '最后三十秒', '终端亮起，回收程序已启动。', '三十秒后，原件将被抹除。', {
      characterIds: ['runner'], visualPrompt: '从女孩肩后推近终端插槽，红色倒计时光环逐格缩短，湿润的金属面板映出她紧张的双眼。',
      role: 'converge', choiceTrigger: { mode: 'at_end', countdownMs: 30000, timeoutChoiceId: 'sell' },
      choices: [
        { ...option('upload', '向全城上传名单', 'broadcast'), lockedMode: 'disabled', lockedHint: '需要先用工号解密芯片',
          condition: { mode: 'all', clauses: [{ variableId: 'decrypted', op: 'eq', value: true }] } },
        option('sell', '交给回收站，换姐姐的下落', 'trap'),
      ],
    }),
    clip(5, 'broadcast', '真相上传', '每一块霓虹屏都亮出了名单。', '人群里，有人叫了我的小名。',
      { characterIds: ['runner', 'hacker'], visualPrompt: '镜头从逐块点亮的青绿巨屏摇落到人群，姐姐拉下兜帽朝女孩微笑，雨滴在霓虹中凝成光斑。',
        ...ending('broadcast', '真相上传', 'good', '姐姐摘下兜帽。她终于能光明正大地回家了。') }),
    clip(6, 'trap', '黑市陷阱', '「交易成功。下一件拍品……」', '屏幕上浮现出我的脸。',
      { characterIds: ['runner'], visualPrompt: '正面特写，终端切换到猩红拍卖界面，女孩惊恐的脸与屏幕扫描肖像重叠，背景巷灯骤然熄灭。',
        ...ending('trap', '黑市陷阱', 'bad', '芯片被清空，黑市挂出了你的整段记忆。') }),
  ];
}

function forkRoad(): StoryNode[] {
  function landscape(focus: number) {
    return frame(1280, 720, '#1c3157', focus === 2 ? '#7cdbb3' : '#ffc186', `
      <g transform="translate(${[0, 310, -340][focus]} 0)">
        <circle cx="320" cy="244" r="225" fill="url(#glow)"/><circle cx="320" cy="244" r="90" fill="#ffefbe"/>
        ${repeat(16, i => `<path fill="#374368" d="M${i * 43 - 65} 465v-${100 + i * 73 % 180}h38V465Z"/>`)}
        ${repeat(18, i => `<path fill="#103945" d="M${i * 44 + 595} 460l58 -${170 + i * 59 % 220}L${i * 44 + 711} 460Z"/>`)}
        <path fill="#17273c" d="M-330 423H1630V720H-330Z"/>
        <path fill="#e5b284" d="M485 720L580 540L285 423H335L640 505L965 423H1015L700 540L795 720Z"/>
        <path d="M640 505V282M640 301H540L514 320L540 339H740L766 358L740 377H640" stroke="#331f31" stroke-width="15" fill="#f6c576"/>
      </g>`);
  }
  return [
    scene(1, 'start', '日落之前', '信封里只有一张地图。左边是城，右边是森林。', landscape(0), {
      characterIds: ['scout'], visualPrompt: '黄昏山脊广角背拍，橙衣信使展开旧地图，左侧城楼逆光镶金，右侧松林升起青雾，两条土路从靴尖分开。',
      choiceTrigger: { mode: 'at_end' }, choices: [option('city', '追着钟声进城', 'city'), option('forest', '沿着萤火入林', 'forest')],
    }),
    scene(2, 'city', '钟楼来信', '城门开启，满城纸鸢挂着回信。', landscape(1), {
      characterIds: ['scout'], visualPrompt: '穿过拱门跟拍信使，夕照染亮砂岩钟楼，数百只纸鸢在屋顶上升起，一封回信飘入手中。',
      ...ending('city', '钟楼来信', 'good', '你找到了等信的整座城。'),
    }),
    scene(3, 'forest', '林中驿站', '萤火停在树洞前，里面藏着一座邮局。', landscape(2), {
      characterIds: ['scout'], visualPrompt: '蓝调时刻镜头穿过湿润松枝，绿萤围绕信使的橙色风帽盘旋，巨杉树洞透出小邮局的暖黄灯光。',
      ...ending('forest', '林中驿站', 'good', '你接过了森林邮差的钥匙。'),
    }),
  ];
}

function emblem(sky: string, light: string, glyph: string) {
  return frame(720, 1280, sky, light, `
    <circle cx="360" cy="492" r="330" fill="url(#glow)" opacity=".55"/>
    <g transform="translate(360 492)" stroke="#fff5d8" stroke-width="5" fill="none">
      <circle r="249" stroke-dasharray="2 24.08"/><circle r="210" fill="${sky}" fill-opacity=".68"/>
      <path d="${glyph}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`);
}

function quizGauntlet(): StoryNode[] {
  const point = { variableId: 'score', op: 'add', value: 1 } as const;
  const timer = { mode: 'at_time', triggerAtMs: 1200, countdownMs: 8000, timeoutTargetNodeId: 'fail', pauseOnPrompt: true } as const;
  return [
    scene(1, 'q1', '第一关', '哪颗行星被称作红色星球？', emblem('#1a1548', '#ad495c', 'M-96 0a96 96 0 1 0 192 0a96 96 0 1 0 -192 0M-124 66L124 -66'), {
      characterIds: ['guide'], visualPrompt: '球形向导在透明星图前悬停，红褐色星球缓缓自转，侧光扫过深谷和环形山，镜头向前推进。',
      choiceTrigger: { ...timer }, choices: [option('mars', '火星', 'q2', { ...point }), option('venus', '金星', 'fail')],
    }),
    scene(2, 'q2', '第二关', '太阳系有多少颗行星？', emblem('#091d45', '#3985c0', 'M-120 0H120M0 -120V120M-85 -85L85 85M-85 85L85 -85'), {
      characterIds: ['guide'], visualPrompt: '俯拍深蓝天文馆，向导沿黄铜轨道掠过，中央太阳仪亮起，微小行星在穹顶投下层层圆影。',
      choiceTrigger: { ...timer }, choices: [option('nine', '九颗', 'fail'), option('eight', '八颗', 'q3', { ...point })],
    }),
    scene(3, 'q3', '第三关', '地球的天然卫星是哪一个？', emblem('#18294e', '#7075b6', 'M32 -107A112 112 0 1 0 107 32A94 94 0 0 1 32 -107Z'), {
      characterIds: ['guide'], visualPrompt: '从向导发亮的镜头反射切入太空远景，蓝色地球边缘升起一弯银月，稀薄大气泛起柔光。',
      choiceTrigger: { ...timer }, choices: [option('moon', '月球', 'champion', { ...point }), option('sun', '太阳', 'fail')],
    }),
    scene(4, 'champion', '星际冠军', '三关全对，天文台为你点亮！', emblem('#48206d', '#de953e', 'M0 -124L30 -38L124 -38L49 19L77 110L0 54L-77 110L-49 19L-124 -38L-30 -38Z'), {
      characterIds: ['guide'], visualPrompt: '天文台穹顶打开，向导托起金色星章，镜头环绕星章一周，背景银河在金色光屑中展开。',
      ...ending('champion', '星际冠军', 'good', '三道星空谜题全部解开。'),
    }),
    scene(5, 'fail', '返航补给', '本次探索结束，准备好再出发了吗？', emblem('#291433', '#b7405a', 'M-76 -76L76 76M-76 76L76 -76'), {
      characterIds: ['guide'], visualPrompt: '星图收拢成一道细线，向导垂下天线，舷窗外星光后退，柔和红灯映亮返航舱。',
      ...ending('fail', '返航补给', 'bad', '答错或超时，下次再来挑战。'),
    }),
  ];
}

function personalityTest(): StoryNode[] {
  const insight = { variableId: 'insight', op: 'add', value: 1 } as const;
  const portrait = (glyph: string) => emblem('#30304a', '#bd7b7a', glyph);
  return [
    scene(1, 'commute', '清晨', '出门早了十分钟，你会走哪条路？', portrait('M-90 100L-28 -88M90 100L28 -88M0 92V55M0 12V-20M0 -57V-80'), {
      characterIds: ['lin'], visualPrompt: '晨光斜穿梧桐树冠，背着帆布包的阿林停在街角，镜头从熟悉的公交站摇向刚开门的花巷。',
      choiceTrigger: { mode: 'at_end' }, choices: [option('lane', '穿过没走过的小巷', 'lunch', { ...insight }), option('usual', '照旧去和邻居打招呼', 'lunch')],
    }),
    scene(2, 'lunch', '午休', '咖啡馆换了菜单，要来点什么？', portrait('M-92 -38H62V18Q62 93 -15 93T-92 18ZM62 -27C141 -27 141 43 62 43M-40 -75V-112M8 -75V-112'), {
      characterIds: ['lin'], visualPrompt: '隔着起雾的咖啡馆玻璃侧拍阿林，窗边光斑落上木桌，手写菜单旁一杯热饮冒着白汽。',
      choiceTrigger: { mode: 'at_end' }, choices: [option('usual-cup', '老样子，给同事也带一杯', 'evening'), option('special', '试试今日特调', 'evening', { ...insight })],
    }),
    scene(3, 'evening', '傍晚', '朋友临时取消了约饭，空出来的晚上怎么过？', portrait('M-90 -94H90V94H-90ZM-90 -36H90M-50 -116V-72M50 -116V-72M-36 26L-8 54L44 2'), {
      characterIds: ['lin'], visualPrompt: '暮色里阿林放下手机，镜头越过肩头，街对面露天舞台亮起串灯，窗内猫咪蜷在沙发上。',
      choiceTrigger: { mode: 'at_end' }, choices: [option('concert', '去听陌生乐队的演出', 'reveal', { ...insight }), option('home', '回家陪猫看电影', 'reveal')],
    }),
    scene(4, 'reveal', '翻开日记', '三个瞬间，拼成今天的你。', portrait('M0 -60Q-54 -100 -114 -74V77Q-54 51 0 91Q54 51 114 77V-74Q54 -100 0 -60V91'), {
      role: 'converge', characterIds: ['lin'], visualPrompt: '俯拍暖光书桌，阿林翻开布面日记，三张拍立得滑向一起，照片边缘泛出细碎金光。',
      events: [{ id: 'profile', kind: 'condition_route', triggerAtMs: 2400, branches: [
        { id: 'high', targetNodeId: 'explorer', condition: { mode: 'all', clauses: [{ variableId: 'insight', op: 'eq', value: 3 }] } },
        { id: 'low', targetNodeId: 'guardian', condition: { mode: 'all', clauses: [{ variableId: 'insight', op: 'eq', value: 0 }] } },
        { id: 'mixed', targetNodeId: 'strategist', isFallback: true },
      ] }],
    }),
    scene(5, 'explorer', '探索者', '好奇心总能带你发现新风景。', portrait('M-105 105L-34 -34L105 -105L34 34ZM-34 -34L34 34'), {
      characterIds: ['lin'], visualPrompt: '清晨广角，阿林迎风站在渡轮甲板上，手持指南针，海面金色的航迹伸向远处新岛。',
      ...ending('explorer', '探索者', 'good', '你喜欢给未知留一个位置。'),
    }),
    scene(6, 'strategist', '策略家', '会尝鲜，也知道什么时候走熟路。', portrait('M-90 90V-90H10V10H90M-108 72L-90 90L-72 72M70 -10L90 10L70 30'), {
      characterIds: ['lin'], visualPrompt: '暖色台灯下，阿林在城市地图上用彩色图钉标记路线，俯拍双手把两条棉线交汇在河边。',
      ...ending('strategist', '策略家', 'good', '你善于在冒险和安稳之间找平衡。'),
    }),
    scene(7, 'guardian', '守护者', '熟悉的人和事，让你的日子有了温度。', portrait('M0 100Q-156 -10 -94 -75Q-50 -120 0 -57Q50 -120 94 -75Q156 -10 0 100Z'), {
      characterIds: ['lin'], visualPrompt: '窗外细雨映着橙色路灯，阿林在沙发上为猫掖好毯子，镜头缓缓拉远，屋内光线柔软。',
      ...ending('guardian', '守护者', 'good', '你擅长把小事变成安心的习惯。'),
    }),
  ];
}

function unboxingShowcase(): StoryNode[] {
  const colors = [
    { id: 'aurora', name: '极光绿', fill: '#60e6c8', detail: '薄荷绿磨砂外壳映出流动的水纹，周围漂浮着半透明亚克力圆片。' },
    { id: 'obsidian', name: '曜石黑', fill: '#252839', detail: '黑色金属网面在窄条侧光下显出细密纹理，黑镜台面映出完整轮廓。' },
    { id: 'ivory', name: '象牙白', fill: '#fff4da', detail: '奶白机身落在浅色石台，柔光透过纱帘，浅金色旋钮边缘浮起柔和高光。' },
  ];
  const studio = (art: string) => frame(720, 1280, '#181934', '#8885ab', `
    <circle cx="360" cy="510" r="390" fill="url(#glow)" opacity=".6"/>${art}`);
  const speaker = (fill: string, x = 360, scale = 1) => `
    <g transform="translate(${x} 576) scale(${scale})">
      <ellipse cy="192" rx="183" ry="26" fill="#11122a" opacity=".45"/>
      <rect x="-140" y="-190" width="280" height="380" rx="84" fill="${fill}" stroke="#fff" stroke-width="4"/>
      <circle cy="34" r="108" fill="#16172c" stroke="#dedff8" stroke-width="6"/>
      <circle cy="34" r="78" fill="none" stroke="${fill}" stroke-width="8" stroke-dasharray="3 6"/>
      <circle cy="-121" r="31" fill="#f6d99e"/><path d="M0 -140v19" stroke="#432c37" stroke-width="6"/>
    </g>`;
  return [
    scene(1, 'gift', '拆封', '轻触封签，打开你的声音礼盒。', studio(`
      <rect x="138" y="354" width="444" height="444" rx="22" fill="#312c51" stroke="#f9dfb1" stroke-width="4"/>
      <path d="M360 354V798M138 576H582" stroke="#edc581" stroke-width="53"/>
      <circle cx="360" cy="576" r="86" fill="#b34857" stroke="#ffedbc" stroke-width="8"/>`), {
      characterIds: ['host'], visualPrompt: '正俯拍深紫色方形礼盒，金缎带交叉处的红色圆封签位于横向正中、纵向45%，戴银戒的手从右侧靠近，柔光铺满桌面。',
      nextNodeId: 'power', events: [{ id: 'seal', kind: 'hotspot', triggerAtMs: 500,
        hotspot: { label: '拆封', xPct: 38, yPct: 38, widthPct: 24, heightPct: 14, targetNodeId: 'power' } }],
    }),
    scene(2, 'power', '点亮音箱', '连点三次，唤醒音箱。', studio(speaker(colors[0].fill)), {
      characterIds: ['host'], visualPrompt: '正面微距，戴银戒的手指轻触薄荷绿圆角音箱的金色旋钮，黑色喇叭边缘的光圈随节拍依次亮起。',
      events: [{ id: 'tap', kind: 'qte', triggerAtMs: 1200, qte: { prompt: '连点三次开机', key: 'J', requiredTaps: 3,
        windowMs: 3500, successTargetNodeId: 'colors', failTargetNodeId: 'colors' } }],
    }),
    scene(3, 'colors', '挑选配色', '哪一台最适合你的房间？', studio(colors.map((c, i) => speaker(c.fill, 144 + i * 216, .65)).join('')), {
      visualPrompt: '正面平视三台圆角音箱，极光绿、曜石黑、象牙白从左到右等距排开，中心横坐标20%、50%、80%，高度45%，浅紫棚景，柔光扫过金色旋钮。',
      choiceTrigger: { mode: 'at_end' }, choices: colors.map(c => option(c.id, c.name, c.id)),
      branchInteraction: { mode: 'scene_hotspots', allowButtonFallback: true, promptText: '点击音箱查看配色',
        zones: colors.map((c, i) => ({ choiceId: c.id, xPct: 20 + i * 30, yPct: 45, hint: c.name, icon: 'signal' })) },
    }),
    ...colors.map((c, i) => scene(i + 4, c.id, c.name, c.detail, studio(speaker(c.fill, 360, 1.35)), {
      visualPrompt: `棚拍单台${c.name}圆角音箱，镜头沿黑色圆形喇叭缓慢环绕至金色旋钮。${c.detail}`,
      ...ending(c.id, c.name, 'good', c.detail),
    })),
  ];
}

type TemplateDefinition = Omit<InteractiveTemplateMeta, 'nodeCount' | 'endingCount'> &
  Required<Pick<InteractiveStoryDocument, 'nodes' | 'variables' | 'cast' | 'production'>> & {
    layout: Record<string, [number, number]>;
  };

const definitions: TemplateDefinition[] = [
  {
    id: 'midnight-station', title: '午夜末班车', subtitle: '零点过后，所有列车都开往昨天。',
    description: '失踪十年的妹妹站在雨里，递来一张只有去程的车票。你有一班车的时间，弄清当年的真相。',
    aspectRatio: '16:9', tags: ['悬疑', '信任度', '隐藏结局', '角色操控'], featured: true,
    kind: 'playable', category: '悬疑', difficulty: 'intermediate',
    nodes: midnight(), layout: {
      platform: [6, 52], ticket: [19, 30], alone: [28, 82], key: [32, 13], promise: [32, 47], arrival: [46, 52],
      signal: [61, 52], lock: [77, 31], tunnel: [77, 84], sunrise: [94, 13], morning: [94, 49], loop: [94, 84],
    },
    cast: [
      { id: 'traveler', name: '旅人', description: '青年男子，湿黑短发，深蓝旧风衣配褪色红围巾，左手戴停走的机械表。' },
      { id: 'sister', name: '妹妹', description: '齐刘海、黑色短发，别着星形发卡，穿浅灰外套，手持一把朱红色长柄伞。' },
    ],
    production: { stylePreset: 'suspense_thriller', defaultDurationSec: 8 },
    variables: [
      { id: 'trust', name: '信任度', type: 'number', initialValue: 0, min: 0, max: 3, showInHud: true, hudLabel: '信任度' },
      { id: 'found_key', name: '密钥线索', type: 'boolean', initialValue: false, showInHud: true, hudLabel: '密钥线索' },
    ],
  },
  {
    id: 'palace-reborn-vertical', title: '金銮惊变', subtitle: '重回赐死那一夜，离落印还剩八秒。',
    description: '御前有人换了遗诏。是当庭夺印，还是让执笔人亲口说出幕后主使？',
    aspectRatio: '9:16', tags: ['重生', '宫廷', '限时抉择'],
    kind: 'playable', category: '古风', difficulty: 'beginner',
    nodes: palace(), layout: { edict: [9, 50], seal: [35, 20], ink: [35, 80], trial: [62, 50], crown: [91, 20], exile: [91, 80] },
    cast: [
      { id: 'empress', name: '皇后', description: '眉眼凌厉，乌发高髻，凤冠垂金珠，朱红绣金广袖，胸前佩一枚青玉。' },
      { id: 'steward', name: '掌印太监', description: '面容清瘦的老者，黑纱高帽，暗紫蟒袍，双手托着白玉玺。' },
      { id: 'scribe', name: '执笔人', description: '年轻文官，青布圆领袍，窄檐乌帽，指尖染墨，右眉有一道浅疤。' },
    ],
    production: { stylePreset: 'guofeng_3d', defaultDurationSec: 8 },
    variables: [{ id: 'authority', name: '威望', type: 'number', initialValue: 0, min: 0, max: 2, showInHud: true, hudLabel: '威望' }],
  },
  {
    id: 'neon-rain-drama', title: '霓虹雨夜：芯片抉择', subtitle: '雨夜深巷捡到发光记忆芯片，30秒内决定它的去向。',
    description: '基于 OpenTV 真实 AI 短剧实拍视频构建的 9:16 竖屏互动短剧样片，体验经典短剧按钮抉择与多结局分支。',
    aspectRatio: '9:16', tags: ['AI实拍视频', '短剧模式', '赛博悬疑'],
    kind: 'playable', category: '科幻', difficulty: 'beginner',
    nodes: neonRain(), layout: { alley: [9, 50], memory: [35, 20], offer: [35, 80], relay: [62, 50], broadcast: [91, 20], trap: [91, 80] },
    cast: [
      { id: 'runner', name: '拾芯者', description: '利落黑短发，耳侧一缕蓝挑染，银色耳机，透明防雨夹克下是深灰背心。' },
      { id: 'hacker', name: '姐姐', description: '高颧骨，银白长发束成低马尾，黑色兜帽边缘嵌着青色光带。' },
    ],
    production: { stylePreset: 'cyberpunk_noir', defaultDurationSec: 5 },
    variables: [{ id: 'decrypted', name: '芯片解密', type: 'boolean', initialValue: false, showInHud: true, hudLabel: '芯片解密' }],
  },
  {
    id: 'fork-road', title: '岔路口', subtitle: '一封信，两条路。', description: '跟随信使，在钟声和萤火之间做一次选择，抵达两个不同的终点。',
    kind: 'skeleton', category: '冒险', difficulty: 'beginner', aspectRatio: '16:9', tags: ['分支选择', '入门模板', '二选一'],
    nodes: forkRoad(), layout: { start: [18, 50], city: [82, 19], forest: [82, 81] },
    cast: [{ id: 'scout', name: '信使', description: '卷发青年，橙色连帽风衣，斜挎磨旧的棕皮邮包，登山靴沾着红土。' }],
    production: { stylePreset: 'cinematic_realism', defaultDurationSec: 8 }, variables: [],
  },
  {
    id: 'quiz-gauntlet', title: '三关限时闯关', subtitle: '每题八秒，点亮天文台。', description: '连续答对三道天文题拿下冠军，答错或超时就要返航。',
    kind: 'skeleton', category: '测评', difficulty: 'beginner', aspectRatio: '9:16', tags: ['限时选择', '答题闯关', '知识互动'],
    nodes: quizGauntlet(), layout: { q1: [8, 25], q2: [36, 25], q3: [64, 25], champion: [92, 25], fail: [64, 84] },
    cast: [{ id: 'guide', name: '星球向导', description: '巴掌大的球形机器人，白色搪瓷外壳，中央一只蓝色镜头，两根短金天线。' }],
    production: { stylePreset: 'anime_2d', defaultDurationSec: 8 },
    variables: [{ id: 'score', name: '得分', type: 'number', initialValue: 0, min: 0, max: 3, showInHud: true, hudLabel: '得分' }],
  },
  {
    id: 'personality-test', title: '隐秘性格测试', subtitle: '把一天过成你的样子。', description: '从通勤到晚餐，三个日常选择悄悄积累分数，最后揭晓你的性格画像。',
    kind: 'skeleton', category: '测评', difficulty: 'intermediate', aspectRatio: '9:16', tags: ['分支选择', '隐藏数值', '多结局测评'],
    nodes: personalityTest(), layout: {
      commute: [7, 50], lunch: [26, 50], evening: [45, 50], reveal: [64, 50], explorer: [93, 14], strategist: [93, 50], guardian: [93, 86],
    },
    cast: [{ id: 'lin', name: '阿林', description: '栗色短卷发，琥珀圆眼镜，杏色针织开衫，帆布包别着一枚绿叶胸针。' }],
    production: { stylePreset: 'anime_2d', defaultDurationSec: 8 },
    variables: [{ id: 'insight', name: '探索倾向', type: 'number', initialValue: 0, min: 0, max: 3, showInHud: false }],
  },
  {
    id: 'unboxing-showcase', title: '新品互动开箱', subtitle: '拆封、点亮，挑出你的配色。', description: '点击礼盒封签，连点三次唤醒音箱，选择喜欢的颜色查看细节。',
    kind: 'skeleton', category: '营销', difficulty: 'beginner', aspectRatio: '9:16', tags: ['画面点击', '快速连点', '种草营销'],
    nodes: unboxingShowcase(), layout: { gift: [8, 50], power: [34, 50], colors: [60, 50], aurora: [92, 14], obsidian: [92, 50], ivory: [92, 86] },
    cast: [{ id: 'host', name: '体验官', description: '手部出镜，修短的透明甲面，右手食指戴细银戒，袖口为米白色罗纹针织。' }],
    production: { stylePreset: 'commercial_clean', defaultDurationSec: 8 }, variables: [],
  },
];

function previewTopology(nodes: StoryNode[], layout: TemplateDefinition['layout']): InteractiveTemplateTopology {
  const edges: InteractiveTemplateTopology['edges'] = [];
  for (const node of nodes) {
    // Draw shared destinations only once (e.g. timeout and incorrect answer).
    const seen = new Set<string>();
    for (const { targetNodeId, kind } of getStoryEdges(node)) {
      if (seen.has(targetNodeId)) continue;
      seen.add(targetNodeId);
      edges.push({ from: node.id, to: targetNodeId, dashed: kind === 'hidden_route' });
    }
  }
  return { edges, nodes: nodes.map(({ id, role, choices }) => {
    const [x, y] = layout[id];
    return { id, role, x, y, hasChoice: choices.length > 0 };
  }) };
}

export const INTERACTIVE_TEMPLATES: InteractiveTemplateMeta[] = definitions.map(({ nodes, layout, variables, cast, production, ...meta }) => ({
  ...meta, nodeCount: nodes.length, endingCount: nodes.filter(node => node.role === 'ending').length,
  interactionCount: nodes.filter(node => node.choices.length || node.events.some(event => event.kind !== 'variable_adjust')).length,
  topology: previewTopology(nodes, layout),
}));

export function createStoryFromTemplate(templateId: string, opts: StoryOptions): InteractiveStoryDocument {
  const template = definitions.find(item => item.id === templateId);
  if (!template) throw new Error(`未知互动影游模板 ${templateId}`);
  const { nodes, variables, cast, production } = structuredClone(template);
  const startNodeId = nodes[0].id;
  return {
    ...createBlankStory({ ...opts, title: opts.title ?? template.title, aspectRatio: template.aspectRatio }),
    sourceKind: 'template', templateId, description: template.description, coverUrl: nodes[0].media.url,
    startNodeId, nodes: autoLayoutStoryNodes(nodes, startNodeId),
    defaultBranchMode: templateId === 'midnight-station' ? 'character_walk' : 'drama_buttons',
    variables, cast, production,
  };
}
