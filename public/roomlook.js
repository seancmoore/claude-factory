// The colour script and the lamp plan of the factory floor (visual round 12, "inside"): one entry per room, read by
// scene3d.js (floor tints, wall caps), decor.js (wall paint), setdress.js (props that carry a lamp) and bakelight.js.
// Pure data, no imports.
//
//   cap     the rounded rail on the wall tops, [night, day]
//   paper   the inner wall above the chair rail; stripe = its second tone
//   dado    the panelling below it; outer = the same wall seen from the corridor, outerLo = its panelling
//   floor   what the floor's texture is multiplied with, [night, day]
//   amb     the colour of the light where no lamp reaches (light bounced off this room's own walls)
//   lamps   [x, y, colour, strength, radius, height]: floor px, radius in px to a quarter of the strength, height in
//           metres (how long the shadows of the furniture are). The first is the key lamp: things are shaded from it.
//   spill   [colour, strength] of the light that falls out through the door
// Strength 1 is a lamp you could read under; a room's far corners should end up near 0.2.
const WARM = '#ffd4a6', AMBER = '#ffc283', CREAM = '#ffe9cc';

export const LOOK = {
  archive: {
    cap: ['#7f92c2', '#9fb0d6'], paper: '#6d7ca2', stripe: '#7887ad', dado: '#5e607a', outer: '#797e9b', outerLo: '#696880',
    floor: ['#9c765e', '#b98a66'], amb: '#767aa4', spill: [WARM, 0.8],
    lamps: [[142, 300, AMBER, 1.5, 78, 0.95], [138, 118, WARM, 0.75, 62, 1.3], [270, 118, WARM, 0.85, 66, 1.3], [402, 118, WARM, 0.75, 62, 1.3], [436, 282, '#9fc3ff', 0.75, 62, 0.8], [270, 215, WARM, 0.35, 120, 1.4]],
  },
  office: {
    cap: ['#b97e84', '#cf9ea2'], paper: '#97616a', stripe: '#a16772', dado: '#785862', outer: '#9f747c', outerLo: '#7f626b',
    floor: ['#c5966c', '#d6a878'], amb: '#9a6d7a', spill: [WARM, 1],
    lamps: [[900, 172, WARM, 1.35, 120, 1.2], [735, 80, AMBER, 0.6, 60, 0.9], [1050, 80, AMBER, 0.6, 60, 0.9], [900, 270, WARM, 0.55, 90, 1.2]],
  },
  antenna: {
    cap: ['#9a8acb', '#b7aadd'], paper: '#716192', stripe: '#79699e', dado: '#635674', outer: '#88779d', outerLo: '#6f627f',
    floor: ['#736694', '#9a90c4'], amb: '#8774bd', spill: ['#b79bff', 0.8],
    lamps: [[1530, 170, '#c9b0ff', 1.15, 100, 1.1], [1385, 122, '#ff9fd2', 0.7, 52, 0.7], [1675, 122, '#7fd6ff', 0.7, 52, 0.7], [1356, 275, '#7fd6ff', 0.6, 48, 0.7], [1704, 275, '#ff9fd2', 0.6, 48, 0.7], [1530, 300, WARM, 0.4, 70, 1.2]],
  },
  lobby: {
    cap: ['#d2a797', '#e6c9ba'], paper: '#d5b9aa', stripe: '#dac0b2', dado: '#a4807c', outer: '#b9968f', outerLo: '#8f7378',
    floor: ['#e3cfb9', '#efe0cc'], amb: '#b1948d', spill: [CREAM, 0.9],
    lamps: [[296, 486, CREAM, 1.1, 92, 1.2], [130, 500, WARM, 0.85, 80, 1.1], [200, 580, WARM, 0.45, 80, 1.1]],
  },
  pods: {
    cap: ['#a3a67f', '#bfc2a0'], paper: '#939271', stripe: '#9b9a79', dado: '#746f5f', outer: '#959077', outerLo: '#787266',
    floor: ['#9e7d5f', '#bd9670'], amb: '#8f8974', spill: [WARM, 0.8],
    lamps: [[580, 552, AMBER, 1.1, 58, 0.7], [780, 552, AMBER, 1.1, 58, 0.7], [980, 552, AMBER, 1.1, 58, 0.7], [480, 556, '#9fd0ff', 0.45, 40, 0.6], [680, 556, '#9fd0ff', 0.45, 40, 0.6], [880, 556, '#9fd0ff', 0.45, 40, 0.6], [730, 470, WARM, 0.35, 150, 1.2]],
  },
  switchboard: {
    cap: ['#6cadb8', '#94c6cd'], paper: '#5a8690', stripe: '#608f99', dado: '#5a6871', outer: '#719096', outerLo: '#647179',
    floor: ['#688d92', '#9cc4c8'], amb: '#6d97a7', spill: ['#bfe8ee', 0.7],
    lamps: [[1157, 500, CREAM, 1.05, 66, 1.0], [1363, 500, CREAM, 1.05, 66, 1.0], [1260, 575, '#8fe4f2', 0.5, 90, 1.2]],
  },
  dock: {
    cap: ['#cd9a72', '#dfb795'], paper: '#b88968', stripe: '#c09170', dado: '#83665c', outer: '#b78e76', outerLo: '#886e66',
    floor: ['#bfa284', '#d8c1a2'], amb: '#ac8975', spill: [WARM, 0.8],
    lamps: [[1610, 545, WARM, 1.15, 84, 1.2], [1690, 480, AMBER, 0.7, 60, 1.2], [1505, 490, AMBER, 0.55, 58, 1.0]],
  },
  planning: {
    cap: ['#e0a483', '#efc2a6'], paper: '#d69a7d', stripe: '#dba387', dado: '#9f6f64', outer: '#c8947e', outerLo: '#946e66',
    floor: ['#d8a987', '#ecc9a8'], amb: '#bb897a', spill: [WARM, 0.8],
    lamps: [[270, 930, CREAM, 1.1, 92, 1.1], [270, 884, '#6ff0cf', 1.0, 74, 0.6], [150, 770, WARM, 0.6, 72, 1.3], [390, 770, WARM, 0.6, 72, 1.3]],
  },
  workbench: {
    cap: ['#cb8075', '#e0a398'], paper: '#b36c62', stripe: '#bb7368', dado: '#80595b', outer: '#b57b74', outerLo: '#866266',
    floor: ['#b27462', '#cf917c'], amb: '#ab716f', spill: [WARM, 0.9],
    lamps: [[750, 915, CREAM, 1.2, 82, 1.0], [1050, 915, CREAM, 1.2, 82, 1.0], [790, 800, AMBER, 0.75, 62, 0.9], [1020, 800, AMBER, 0.75, 62, 0.9], [900, 900, WARM, 0.35, 100, 1.4]],
  },
  engine: {
    cap: ['#72b093', '#9accb2'], paper: '#5a8b75', stripe: '#60947e', dado: '#576862', outer: '#71907f', outerLo: '#63716b',
    floor: ['#668977', '#8fbda9'], amb: '#6a9486', spill: [WARM, 0.8],
    lamps: [[1560, 880, WARM, 0.9, 92, 1.2], [1405, 838, '#ff8a3c', 1.35, 62, 0.35], [1670, 800, '#8dffc4', 0.6, 60, 0.7], [1530, 925, '#ffd08a', 0.7, 58, 0.2], [1715, 960, AMBER, 0.45, 50, 0.9]],
  },
};

// Lanterns on the corridor side of the rooms' south walls: [x, wall line y]. bakelight.js washes the wall and the
// floor under each one, setdress.js hangs the lantern.
export const LANTERNS = [
  [110, 330], [428, 330], [676, 330], [1124, 330], [1372, 330], [1694, 330],
  [92, 610], [308, 610], [452, 610], [640, 610], [820, 610], [1008, 610], [1140, 610], [1380, 610], [1512, 610], [1718, 610],
  [92, 1010], [448, 1010], [662, 1010], [1138, 1010], [1352, 1010], [1708, 1010],
];
// Other light in the corridors: [x, y, colour, strength, radius], from the things that stand in the four alcoves.
export const NOOKS = [
  [532, 96, '#8fd8ff', 1.0, 58], [560, 230, WARM, 0.5, 70],
  [1270, 92, '#ffb9a0', 1.0, 58], [1226, 240, WARM, 0.5, 70],
  [556, 846, AMBER, 1.25, 72], [1246, 836, '#c79bff', 1.0, 60], [1246, 950, WARM, 0.5, 60],
  [-2, 525, CREAM, 0.9, 70], [1790, 533, WARM, 0.8, 70],
];
export const LANTERN_COLOR = '#ffcf9a';
