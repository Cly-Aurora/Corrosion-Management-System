/* 全局界面状态（会话内，不持久化） */
const state = {
  tab: {},          // 各路由当前标签页
  section: {},      // 折叠状态
  busy: false,
  modal: null,
  selected: null,
  importResult: null,
  dash: 'cmf',
  cmfFilter: '全部'
};

/* 跨模块共享的界面局部状态（eCH、测量集、IOW 等） */
const ui = {
  dashScope: 'ALL',
  echStep: 1,
  echTab: 'Inspection data and codes',
  echSec: null,
  echConfirm: false,
  echId: null,
  annoMode: false,
  annoSel: null,
  kbCategory: '全部',
  kbQuery: '',
  kbCode: '5.1',
  msetStep: 1,
  msetCircuits: [],
  msetPick: [],
  msetId: null,
  msetCalcConfirm: false,
  iowTab: null,
  dmLoopView: null,
  eqTreeTab: 'asset',
  eqNode: 'ALL',
  eqKind: '全部',
  eqCondFilter: '全部',
  eqRisk: '全部',
  eqSort: 'status',
  eqQuery: '',
  eqTreeQuery: '',
  compSelected: null,
  compSubView: 'matrix',
  /* 工况核认：草稿按 unitId 常驻内存（会话内），切换部件/本地重渲染不丢；保存成功才清除 */
  conditionDrafts: {},
  conditionView: { equipmentId: null, activeUnitId: null, savingUnitId: null, error: '', notice: null },
  archiveView: {
    equipmentId: null,
    query: '',
    collapsed: {},
    modal: null,
    modalTab: 'review'
  },
  thicknessTrend: {
    equipmentId: null,
    partId: ''
  },
  iowView: {
    equipmentId: null,
    selectedIowId: ''
  },
  workpackView: {
    equipmentId: null,
    subview: 'trend',
    recordScope: 'part',
    treeTab: 'task',
    treeQuery: '',
    selectedTaskId: 'ALL',
    selectedSource: 'ALL',
    selectedDate: 'ALL',
    query: '',
    taskTypeFilter: 'ALL',
    focusedTaskId: null,
    drawerEchId: null
  },
  cmf: {
    scope: 'ALL',
    severity: '全部',
    tab: 'bad-actors',
    gapView: 'effective',
    srcFilter: '全部来源',
    typeFilter: '全部类型',
    badQuery: '',
    iowFilter: '全部',
    drawerId: null,
    hiddenSources: {}
  },
  loopsView: {
    tab: 'loops',
    status: '全部',
    query: '',
    iowFilter: '全部',
    iowQuery: '',
    memberFilter: '全部',
    memberQuery: '',
    taskStatus: '全部',
    taskMechFilter: ''
  },
  componentsView: {
    scope: 'ALL',
    activeTab: 'triage',
    stageFilter: 'all',
    triageKind: 'ALL',
    triageQuery: '',
    regKind: 'ALL',
    regPartType: 'ALL',
    regCondFilter: 'ALL',
    regMechFilter: 'ALL',
    regQuery: '',
    drawerUnitId: null,
    drawerStep: 'cond',
    pendingMultiDisable: null,
    syncedCompSelected: null,
    lastListIds: []
  },
  cmlView: {
    scope: 'ALL',
    activeTab: 'register',
    regKind: 'ALL',
    regStatus: 'ALL',
    regPosition: 'ALL',
    regQuery: '',
    badSource: '全部来源',
    badType: '全部类型',
    badSeverity: '全部',
    badQuery: '',
    drawerCmlName: null,
    drawerFocusSource: null,
    hiddenSources: {},
    lastListNames: []
  },
  schedFilter: '全部',
  schedQuery: '',
  schedulesView: {
    scope: 'ALL',
    activeTab: 'tasks',
    typeFilter: '全部类型',
    auditFilter: '全部',
    auditQuery: '',
    drawerTaskId: null,
    echSource: '全部来源',
    echQuery: '',
    expandedEchId: null
  }
};

export { state, ui };
