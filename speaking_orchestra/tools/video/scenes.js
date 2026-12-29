// 홍보 영상 「서시」의 다섯 장면. 한 장이 끝날 때마다 악기가 들어와 4 → 8 → 14 → 18 → 모두로 쌓인다.
// 시점 좌표: 지휘자가 원점, 관객 쪽이 +z, 왼쪽이 -x. cam은 [처음, 끝] 두 자리 사이를 천천히 움직인다.
const C1 = [['violin1', 2], ['flute', 0], ['oboe', 0], ['cello', 1]];
const C2 = [...C1, ['violin1', 0], ['violin1', 1], ['violin2', 2], ['clarinet', 0]];
const C3 = [...C2, ['viola', 0], ['cello', 0], ['bass', 0], ['bassoon', 0], ['horn', 0], ['glockenspiel', 0]];
const C4 = [...C3, ['trumpet', 0], ['harp', 0], ['piano', 0], ['timpani', 0]];
const SCENES = [
  {lines: ['죽는 날까지 하늘을 우러러', '한 점 부끄럼이 없기를,'], cast: C1, label: '악기 4', lead: 3.1, tail: 0.9, db: -20, title: true, eyes: true, puff: 0.5,
    cam: [{pos: [0.25, 2.75, 1.9], at: [0.35, 0.95, -4.2], fov: 40}, {pos: [0.25, 2.65, 1.55], at: [0.35, 0.92, -4.2], fov: 39}]},
  {lines: ['잎새에 이는 바람에도', '나는 괴로워했다.'], cast: C2, label: '악기 8', lead: 0.9, tail: 0.9, db: -18.5, puff: 0.6,
    cam: [{pos: [-6.1, 3.5, 2.4], at: [-0.3, 0.9, -3.4], fov: 36}, {pos: [-5.3, 3.3, 2.9], at: [-0.3, 0.9, -3.4], fov: 36}]},
  {lines: ['별을 노래하는 마음으로', '모든 죽어가는 것을 사랑해야지'], cast: C3, label: '악기 14', lead: 0.9, tail: 0.9, db: -17, puff: 0.8,
    cam: [{pos: [9.4, 5, 3.4], at: [0, 0.9, -4.4], fov: 37}, {pos: [8.3, 4.9, 4.7], at: [0, 0.9, -4.4], fov: 37}]},
  {lines: ['그리고 나한테 주어진 길을', '걸어가야겠다.'], cast: C4, label: '악기 18', lead: 0.9, tail: 1.1, db: -20, puff: 0.8,
    cam: [{pos: [0, 4.3, 5.8], at: [0, 1.35, -5], fov: 40}, {pos: [0, 3.9, 5], at: [0, 1.35, -5], fov: 40}]},
  {lines: ['오늘 밤에도 별이 바람에 스치운다.'], cast: null, label: '모든 악기', lead: 1.6, tail: 6.5, db: -14.5, hall: true,
    cam: [{pos: [0.8, 10.8, 24.5], at: [0, 1.35, -3], fov: 27}, {pos: [0.8, 12.4, 29.5], at: [0, 1.5, -2.4], fov: 28.5}]}
];
if (typeof module !== 'undefined') module.exports = {SCENES};
