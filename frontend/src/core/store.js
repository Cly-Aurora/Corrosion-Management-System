/* 全局界面状态（会话内，不持久化） */
const state = {
  tab: {},          // 各路由当前标签页
  section: {},      // 折叠状态
  busy: false,
  modal: null,
  selected: null,
  dash: 'cmf',      // 仪表板当前视图（默认 CMF - 现代化）
  dashMenu: false,
  cmfFilter: '全部'
};

/* 跨模块共享的界面局部状态（eCH、测量集、屏障、IOW 等） */
const ui = {
  echStep: 1,
  echTab: 'Inspection data and codes',
  echSec: null,
  echConfirm: false,
  echId: null,
  annoMode: false,
  annoSel: null,
  msetStep: 1,
  msetCircuits: [],
  msetPick: [],
  msetId: null,
  msetCalcConfirm: false,
  cairId: null,
  cairTab: null,
  iowTab: null,
  dmLoopView: null,
  barrierFilter: '\u5168\u90e8',
  barrierDm: ''
};

export { state, ui };
