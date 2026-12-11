/* ============================================================
   Mock 数据 —— IMS PEI 原型（中文版）
   厂区/设备命名参照 Cenosco IMS 演示数据
   ============================================================ */

const DB = {
  user: "卢克·古罗塔",
  site: "培训环境",
  plant: "培训装置",
  unit: "常减压装置",
  orgPath: ["培训环境", "培训装置", "常减压装置"],

  /* ---------------- 设备 ---------------- */
  equipment: [
    {
      id: "E000199", short: "煤油冷却器", group: "换热器", sapType: "M_EXCH_SHEL",
      material: "碳钢", start: "2005-01-21", active: true, status: "在役",
      sap: "620199", hierarchy: "常减压装置 / 200 单元 / 煤油冷却器",
      description: "煤油冷却器", reason: "2 类", critical: "2 类",
      hemp: true, performRbi: true, spare: false,
      manufacturer: "CZ 8064CN", mfr: "", partNo: "ET", serial: "76956",
      supplier: "", purchased: "",
      jurisdiction: "", longitude: "4.4777", latitude: "51.9244",
      lastModified: "1997-09-05 15:31"
    },
    { id: "E000235", short: "原油预热装置 1", group: "换热器", sapType: "M_EXCH_SHEL",
      material: "碳钢", start: "2007-03-12", active: true, status: "在役", sap: "620235",
      hierarchy: "常减压装置 / 100 单元 / 预热系统", description: "原油预热装置 1",
      reason: "1 类", critical: "1 类", hemp: true, performRbi: true, spare: false,
      manufacturer: "CZ 8064CN", mfr: "", partNo: "ET", serial: "77102", supplier: "", purchased: "",
      jurisdiction: "", longitude: "4.4777", latitude: "51.9244", lastModified: "2019-02-02 09:12" },
    { id: "P000451", short: "塔顶管线 6\"", group: "管道", sapType: "M_PIPE",
      material: "碳钢", start: "2001-06-04", active: true, status: "在役", sap: "620451",
      hierarchy: "常减压装置 / 200 单元 / 塔顶系统", description: "塔顶管线 6\"",
      reason: "2 类", critical: "2 类", hemp: false, performRbi: true, spare: false,
      manufacturer: "", mfr: "", partNo: "", serial: "", supplier: "", purchased: "",
      jurisdiction: "", longitude: "", latitude: "", lastModified: "2018-11-08 11:40" },
    { id: "V000112", short: "分离罐", group: "容器", sapType: "M_VESSEL",
      material: "碳钢", start: "1999-09-17", active: true, status: "在役", sap: "620112",
      hierarchy: "常减压装置 / 200 单元 / 塔顶系统", description: "塔顶分离罐",
      reason: "1 类", critical: "1 类", hemp: true, performRbi: true, spare: false,
      manufacturer: "", mfr: "", partNo: "", serial: "", supplier: "", purchased: "",
      jurisdiction: "", longitude: "", latitude: "", lastModified: "2020-03-14 08:05" },
    { id: "T000903", short: "石脑油储罐 12", group: "储罐", sapType: "M_TANK",
      material: "碳钢", start: "1996-02-02", active: true, status: "停用", sap: "620903",
      hierarchy: "常减压装置 / 罐区 / T-12", description: "石脑油储罐 12",
      reason: "3 类", critical: "3 类", hemp: false, performRbi: false, spare: true,
      manufacturer: "", mfr: "", partNo: "", serial: "", supplier: "", purchased: "",
      jurisdiction: "", longitude: "", latitude: "", lastModified: "2015-06-01 16:22" }
  ],

  /* ---------------- 计划（设备 E000199） ---------------- */
  schedules: [
    { id: "BOPE790175", type: "修复", next: "2020-10-06", desc: "涂装施工", circuit: "无", pending: "已取消", category: "修复", last: "2005-08-21", status: "最终批准", diff: 180, interval: "5 年" },
    { id: "D0179-00736", type: "腐蚀", next: "2020-04-27", desc: "减薄", circuit: "C-000199-A", pending: "进行中", category: "检验", last: "2005-08-21", status: "进行中", diff: 180, interval: "5 年" },
    { id: "D000000035", type: "腐蚀", next: "2020-08-21", desc: "减薄", circuit: "C-000199-A", pending: "进行中", category: "检验", last: "2023-01-26", status: "进行中", diff: 180, interval: "5 年" },
    { id: "INSP007511", type: "检验", next: "2020-08-21", desc: "外部检验", circuit: "无", pending: "草稿", category: "检验", last: "2019-08-05", status: "草稿", diff: 60, interval: "5 年" },
    { id: "INSP007569", type: "检验", next: "2024-04-30", desc: "外部检验", circuit: "无", pending: "行政终审", category: "检验", last: "2019-04-22", status: "行政终审", diff: 60, interval: "5 年" }
  ],

  /* ---------------- 条件历史 ---------------- */
  conditionHistory: [
    { id: "ECH-0001284", date: "2020-01-26", event: "检验", desc: "外部目视检验", scope: "INSP007511", status: "已批准", by: "古罗塔" },
    { id: "ECH-0001271", date: "2019-08-05", event: "检验", desc: "外部目视检验", scope: "INSP007569", status: "已批准", by: "德弗里斯" },
    { id: "ECH-0001240", date: "2019-04-22", event: "修复", desc: "涂层修补", scope: "BOPE790175", status: "已批准", by: "巴克尔" },
    { id: "ECH-0001199", date: "2018-11-12", event: "检验", desc: "外部目视检验", scope: "INSP007511", status: "已批准", by: "古罗塔" }
  ],

  /* ---------------- 回路 ---------------- */
  circuits: [
    { id: "C-000199-A", name: "煤油冷却器回路", equipment: "E000199", cmls: 20,
      material: "碳钢", strategy: "外检策略", intervalFactor: 1.0, suggestedCr: 0.10,
      eva: true, tubes: 20, status: "启用", lastModified: "2020-10-11 由 古罗塔" },
    { id: "C-000235-A", name: "预热装置 1 壳程回路", equipment: "E000235", cmls: 24,
      material: "碳钢", strategy: "外检策略", intervalFactor: 1.0, suggestedCr: 0.12,
      eva: true, tubes: 24, status: "启用", lastModified: "2021-02-03 由 德弗里斯" },
    { id: "C-000451-A", name: "塔顶管线 6\" 回路", equipment: "P000451", cmls: 12,
      material: "碳钢", strategy: "内检策略", intervalFactor: 1.0, suggestedCr: 0.15,
      eva: false, tubes: 0, status: "启用", lastModified: "2020-09-21 由 巴克尔" },
    { id: "C-000112-A", name: "分离罐壳体回路", equipment: "V000112", cmls: 16,
      material: "碳钢", strategy: "内检策略", intervalFactor: 1.0, suggestedCr: 0.08,
      eva: false, tubes: 0, status: "启用", lastModified: "2020-03-14 由 古罗塔" }
  ],

  /* ---------------- 回路 C-000199-A 的监测点（20 根管） ---------------- */
  cmls: Array.from({ length: 20 }, (_, i) => {
    const n = i + 1;
    const row = Math.floor(i / 5) + 1;
    const col = (i % 5) + 1;
    const nominal = 7.06;
    const meas = +(6.98 + ((i * 7) % 11) / 100).toFixed(3);
    const renewal = 6.40;
    return {
      name: String(101 + i),
      desc: "管 A-" + String(row).padStart(2, "0") + "." + "ABCDE"[col - 1],
      type: "管",
      drain: "", renewal,
      method: "超声测厚", measuredJit: "",
      charTk: nominal, position: "R" + row + "C" + col,
      maxCr: 0.12, lastDate: i % 4 === 0 ? "2020-01-26" : "2019-11-18",
      lastValue: meas, drawing: "DWG-199-01",
      evaRow: row, evaCol: col,
      status: i % 7 === 0 ? "默认" : "已测量"
    };
  }),

  /* ---------------- 测量集 ---------------- */
  measurementSets: [
    { id: "SE1198M15739", desc: "煤油冷却器 — 2020 年超声测厚", status: "已计算", created: "2020-01-22 09:10", by: "古罗塔", imported: "2020-01-22", technician: "维尔梅尔", updatedBy: "古罗塔" },
    { id: "SE1198M15688", desc: "预热装置 1 — 2019 年超声测厚", status: "已批准", created: "2019-11-18 14:02", by: "德弗里斯", imported: "2019-11-19", technician: "维尔梅尔", updatedBy: "德弗里斯" },
    { id: "SE1198M15502", desc: "煤油冷却器 — 基准测量", status: "已批准", created: "2015-03-12 10:37", by: "巴克尔", imported: "2015-03-13", technician: "斯米特", updatedBy: "巴克尔" }
  ],

  /* ---------------- 极值分析 EVA ---------------- */
  eva: {
    inspectionEvent: "检验完成：2020-01-22 09:10:42",
    measurementSet: "SE1198M15739",
    reassessment: "2023-01-26",
    sigLimit: "公司规则",
    commission: "投用日期：2016-07-20",
    commissionStatus: "状态：书面批准",
    strata: [
      { name: "分层 1", cmls: 10, pct: 50, mw: "6.9", looks: "常规", by: "古罗塔", date: "2023-01-26" },
      { name: "分层 2", cmls: 6, pct: 30, mw: "7.0", looks: "常规", by: "古罗塔", date: "2023-01-26" }
    ],
    results: [
      { stratum: "分层 1", calc: "2023-01-26 11:42", by: "古罗塔", loc: 7.012, scale: 0.081, ks: 0.041, ad: 0.312,
        d99: 6.851, d95: 6.884, d90: 6.907, d80: 6.941, q99: 6.842, q95: 6.876, q90: 6.902, q80: 6.938,
        minRem: 6.720, cr99: 0.089, cr95: 0.096, cr90: 0.104, cr80: 0.121, cl: 6.791, most: 0.124, driving: true },
      { stratum: "分层 2", calc: "2023-01-26 11:43", by: "古罗塔", loc: 7.028, scale: 0.064, ks: 0.038, ad: 0.287,
        d99: 6.902, d95: 6.921, d90: 6.938, d80: 6.961, q99: 6.896, q95: 6.918, q90: 6.934, q80: 6.958,
        minRem: 6.810, cr99: 0.071, cr95: 0.078, cr90: 0.085, cr80: 0.098, cl: 6.874, most: 0.101, driving: false }
    ],
    charts: { labels: ["99%", "95%", "90%", "80%", "最可能"],
      minRem: [6.720, 6.780, 6.820, 6.880, 6.930],
      corr: [0.089, 0.096, 0.104, 0.121, 0.124] }
  },

  /* ---------------- 腐蚀回路 ---------------- */
  loops: [
    { id: "INPEXS4-CEMD", name: "常压塔顶系统", parent: "常减压装置", product: "INPEXS4-CEMD",
      hierarchy: "培训环境 / 培训装置 / 常减压装置", active: true, effective: "2016-01-01",
      area: "200 单元", color: "#4f8f45", connected: "INPEXS4-OVHD、INPEXS4-REFLUX", material: "碳钢 + 内衬金属复合层",
      dms: 3, barriers: 5, status: "处于许可状态", modified: "2020-10-11 由 古罗塔" },
    { id: "INPEXGIL-CTJ1", name: "汽油精制系统", parent: "常减压装置", product: "INPEXGIL-CTJ1",
      hierarchy: "培训环境 / 培训装置 / 常减压装置", active: true, effective: "2016-01-01",
      area: "100 单元", color: "#4f8f45", connected: "—", material: "碳钢",
      dms: 2, barriers: 3, status: "用于测试腐蚀管理框架与操作窗口导入", modified: "2020-05-13 由 巴克尔" },
    { id: "INPEXS4-DIST-LOAD", name: "常压馏出系统", parent: "常减压装置", product: "INPEXS4-DIST-LOAD",
      hierarchy: "培训环境 / 培训装置 / 常减压装置", active: true, effective: "2016-01-01",
      area: "200 单元", color: "#4f8f45", connected: "INPEXS4-CEMD", material: "碳钢",
      dms: 2, barriers: 2, status: "启用", modified: "2020-09-02 由 德弗里斯" },
    { id: "INPEXS4-OVHD", name: "塔顶管线系统", parent: "常减压装置", product: "INPEXS4-OVHD",
      hierarchy: "培训环境 / 培训装置 / 常减压装置", active: true, effective: "2016-01-01",
      area: "200 单元", color: "#4f8f45", connected: "INPEXS4-CEMD、INPEXS4-DIST-LOAD", material: "碳钢",
      dms: 2, barriers: 4, status: "启用", modified: "2020-08-18 由 巴克尔" },
    { id: "INPEXS4-REFLUX", name: "回流罐系统", parent: "常减压装置", product: "INPEXS4-REFLUX",
      hierarchy: "培训环境 / 培训装置 / 常减压装置", active: true, effective: "2016-01-01",
      area: "200 单元", color: "#4f8f45", connected: "INPEXS4-CEMD", material: "碳钢",
      dms: 2, barriers: 3, status: "启用", modified: "2020-07-06 由 德弗里斯" }
  ],

  loopDetail: {
    description: "本腐蚀回路涵盖常压塔上部、常压塔塔顶、一级与二级冷凝器及回流罐、一级石脑油至回流段与石脑油汽提塔、二级汽油至 UHP K-1，以及二级排放气至 K-1 单元。",
    process: "常压塔（T-101）塔顶经冷凝以保持高于露点的温差。一级塔顶冷凝器（常压塔回流冷凝器 E-102A/B）与来自罐区的原油换热，冷凝塔顶油气。塔顶温度通过调节回流量间接控制。系统另设两台并联的一级回流罐。",
    corrosion: "本回路所有设备均为碳钢，湿态工况下带内衬。",
    typical: [
      { k: "碳钢", v: "碳钢" },
      { k: "典型操作温度", v: "最低 -0.5 / 最高 160" }
    ]
  },

  dms: [
    { code: "CUI-CS", name: "外部保温层下腐蚀（碳钢）", category: "外部", mitigated: 0.10, unmitigated: 0.20,
      strategy: "外检策略", mii: "5 年", actualCr: null, circuit: null, barriers: 2, status: "green", note: "外部检验中已确认涂层状况。" },
    { code: "SCC-CS", name: "应力腐蚀开裂", category: "老化相关", mitigated: 0.05, unmitigated: 0.15,
      strategy: "外检策略", mii: null, actualCr: 0.09, circuit: "C-000199-A", barriers: 1, status: "amber", note: "顶部封头保温层存在进水。" },
    { code: "THIN-HCL", name: "盐酸减薄", category: "内部", mitigated: 0.10, unmitigated: 0.25,
      strategy: "内检策略", mii: null, actualCr: 0.12, circuit: "C-000199-A", barriers: 2, status: "yellow", note: "工艺波动期间 pH 超出控制窗口。" }
  ],

  barriers: [
    { dm: "CUI-CS", type: "涂层与涂装", indicator: "检验发现", status: "green", consequence: "中", likelihood: "低", nextUpdate: "2026-06-01", material: "碳钢" },
    { dm: "CUI-CS", type: "涂层与涂装（顶部封头）", indicator: "规格", status: "amber", consequence: "高", likelihood: "中", nextUpdate: "2026-03-01", material: "碳钢" },
    { dm: "SCC-CS", type: "涂层与涂装", indicator: "检验发现", status: "amber", consequence: "高", likelihood: "中", nextUpdate: "2026-03-01", material: "碳钢" },
    { dm: "THIN-HCL", type: "pH 控制", indicator: "工艺数据", status: "yellow", consequence: "高", likelihood: "高", nextUpdate: "2025-12-01", material: "碳钢 + 复合层", iow: "pH / 温度" },
    { dm: "THIN-HCL", type: "缓蚀剂", indicator: "工艺数据", status: "green", consequence: "中", likelihood: "低", nextUpdate: "2026-09-01", material: "碳钢 + 复合层" },
    /* —— 红色屏障（用于驾驶舱下钻）—— */
    { dm: "CUI-CS", type: "涂层与涂装", indicator: "检验发现", status: "red", consequence: "高", likelihood: "高", nextUpdate: "2025-12-20", material: "碳钢", equipment: "E000199", loop: "INPEXS4-CEMD", note: "顶部封头涂层已出现起皮与锈蚀，上一次检验确认劣化面积 > 5%，已超过复核日期。" },
    { dm: "CUI-CS", type: "保冷层下腐蚀（保冷）", indicator: "检验发现", status: "red", consequence: "高", likelihood: "高", nextUpdate: "2025-11-30", material: "碳钢", equipment: "E000235", loop: "INPEXS4-OVHD", note: "保冷层进水，局部壁厚损失接近更新厚度。" },
    { dm: "THIN-HCL", type: "pH 控制", indicator: "工艺数据", status: "red", consequence: "高", likelihood: "高", nextUpdate: "2025-12-05", material: "碳钢 + 复合层", equipment: "E000199", loop: "INPEXS4-CEMD", iow: "pH / 温度", note: "近 30 天 pH 有 4 次跌破完整性下限 5.0，最长一次持续 3.5 小时。" },
    { dm: "SCC-CS", type: "涂层与涂装（顶部封头）", indicator: "规格", status: "red", consequence: "高", likelihood: "中", nextUpdate: "2025-12-28", material: "碳钢", equipment: "E000199", loop: "INPEXS4-CEMD", note: "保温层密封破损，存在外部氯离子应力腐蚀风险。" },
    { dm: "CUI-CS", type: "涂层与涂装（管线）", indicator: "检验发现", status: "amber", consequence: "中", likelihood: "中", nextUpdate: "2026-02-10", material: "碳钢", equipment: "P000451", loop: "INPEXS4-OVHD", note: "塔顶管线局部涂层粉化。" }
  ],

  iows: [
    { variable: "pH 值", unit: "pH", tag: "PI-2041A", desc: "塔顶回流罐 pH", engUnit: "pH", value: "5.8", location: "E-102A 出口", tMin: "5.5", tMax: "6.5", iMin: "5.0", iMax: "7.0", freq: "1 小时", excFreq: "1 小时", upper: "", lower: "", classification: "关键", maxSingle: "2 小时", maxCum: "8 小时", maxCount: "3", status: "green" },
    { variable: "温度", unit: "°C", tag: "TI-2044", desc: "塔顶管线温度", engUnit: "°C", value: "118", location: "T-101 塔顶", tMin: "105", tMax: "125", iMin: "95", iMax: "135", freq: "5 分钟", excFreq: "15 分钟", upper: "135", lower: "95", classification: "常规", maxSingle: "4 小时", maxCum: "12 小时", maxCount: "5", status: "amber" },
    { variable: "氯离子", unit: "ppm", tag: "AI-2050", desc: "塔顶氯离子含量", engUnit: "ppm", value: "12", location: "E-102A 入口", tMin: "", tMax: "20", iMin: "", iMax: "35", freq: "8 小时", excFreq: "8 小时", upper: "35", lower: "", classification: "关键", maxSingle: "8 小时", maxCum: "16 小时", maxCount: "2", status: "yellow" }
  ],

  /* ---------------- 风险评估 ---------------- */
  rbi: [
    { component: "T-101 顶部封头", loop: "INPEXS4-CEMD", fm: "老化相关", status: "实施中", assessment: "RBI-2020-014", interval: "5 年" },
    { component: "E-102A 壳体", loop: "INPEXS4-CEMD", fm: "老化相关", status: "已实施", assessment: "RBI-2020-015", interval: "5 年" },
    { component: "P-204 塔顶管线", loop: "INPEXS4-CEMD", fm: "非老化相关", status: "已实施", assessment: "RBI-2020-016", interval: "10 年" }
  ],

  /* ---------------- 看板 ---------------- */
  dash: {
    kpi: { red: 60, amber: 32, yellow: 14, green: 59, blue: 685, all: 850 },
    redTypes: [
      { label: '保温层下腐蚀 - 涂装', none: 0, yellow: 2, blue: 4, lightblue: 6, red: 12 },
      { label: '保温层下腐蚀 - 保冷', none: 1, yellow: 3, blue: 5, lightblue: 4, red: 9 },
      { label: '微生物腐蚀', none: 0, yellow: 1, blue: 2, lightblue: 2, red: 4 },
      { label: '工艺侧腐蚀', none: 0, yellow: 1, blue: 2, lightblue: 1, red: 4 },
      { label: '保温层下腐蚀 - 外部', none: 1, yellow: 1, blue: 3, lightblue: 2, red: 8 },
      { label: '保温层下腐蚀 - 内部', none: 0, yellow: 0, blue: 3, lightblue: 0, red: 6 },
      { label: '保温层下腐蚀 - 壁厚损失', none: 0, yellow: 0, blue: 2, lightblue: 1, red: 5 },
      { label: '地上管道腐蚀', none: 0, yellow: 0, blue: 4, lightblue: 1, red: 4 }
    ],
    dmTable: [
      { name: '保温层下腐蚀-碳钢', count: 60 },
      { name: '湿二氧化碳腐蚀', count: 12 },
      { name: '大气腐蚀', count: 13 },
      { name: '酸性水腐蚀', count: 7 },
      { name: '胺致应力腐蚀', count: 5 },
      { name: '外部氯离子应力腐蚀', count: 2 },
      { name: '盐酸-水（NACE）', count: 1 },
      { name: '硫酸盐还原菌腐蚀', count: 1 },
      { name: '冷却水腐蚀', count: 1 },
      { name: '保温层下腐蚀-碳钢（二期）', count: 1 }
    ],
    cmfTable: [
      { name: '常压塔顶系统', number: 'INPEXS4-CEMD', dm: 3, barrier: 'red' },
      { name: '塔顶管线系统', number: 'INPEXS4-OVHD', dm: 2, barrier: 'red' },
      { name: '回流罐系统', number: 'INPEXS4-REFLUX', dm: 2, barrier: 'amber' },
      { name: '汽油精制系统', number: 'INPEXGIL-CTJ1', dm: 2, barrier: 'green' },
      { name: '常压馏出系统', number: 'INPEXS4-DIST-LOAD', dm: 2, barrier: 'green' }
    ],
    barrierByGroup: {
      labels: ["建筑", "管束", "换热器", "管道", "储罐", "容器", "P-204", "P-206", "P-208", "E-102", "E-104", "T-101", "T-103", "V-301", "V-303", "V-305", "V-307"],
      series: [
        { name: "蓝色", color: "#5b9bd5", values: [0, 0, 18, 96, 34, 22, 14, 12, 10, 18, 16, 22, 20, 8, 6, 5, 4] },
        { name: "绿色", color: "#7cb342", values: [0, 1, 6, 34, 12, 8, 4, 4, 3, 6, 5, 8, 7, 2, 2, 1, 1] },
        { name: "黄色", color: "#e8d64a", values: [0, 0, 3, 18, 6, 4, 2, 2, 1, 3, 2, 4, 3, 1, 1, 0, 0] },
        { name: "琥珀色", color: "#e8a33d", values: [0, 0, 2, 12, 4, 3, 1, 1, 1, 2, 1, 3, 2, 1, 0, 0, 0] },
        { name: "红色", color: "#c0504d", values: [0, 0, 2, 9, 3, 2, 1, 1, 0, 1, 1, 2, 1, 0, 0, 0, 0] }
      ]
    },
    redByType: [
      { label: "外部保温层下腐蚀", red: 21, amber: 12, yellow: 8, green: 9, blue: 40 },
      { label: "减薄", red: 18, amber: 9, yellow: 5, green: 12, blue: 55 },
      { label: "应力腐蚀开裂", red: 9, amber: 6, yellow: 3, green: 7, blue: 22 },
      { label: "保温层下腐蚀", red: 6, amber: 4, yellow: 2, green: 5, blue: 18 },
      { label: "冲蚀", red: 3, amber: 2, yellow: 1, green: 3, blue: 12 },
      { label: "硫化氢损伤", red: 1, amber: 1, yellow: 0, green: 2, blue: 6 }
    ],
    dms: [
      { name: "保温层下腐蚀-碳钢", count: 34 }, { name: "减薄-碳钢", count: 28 }, { name: "应力腐蚀开裂-碳钢", count: 19 },
      { name: "硫化氢损伤", count: 14 }, { name: "冲蚀-碳钢", count: 11 }, { name: "保温层下腐蚀", count: 9 },
      { name: "胺致应力腐蚀", count: 7 }, { name: "氢致开裂", count: 5 }, { name: "碳酸盐应力腐蚀", count: 4 }
    ],
    trend: [58, 60, 57, 54, 55, 52, 50, 49, 51, 48, 46, 44, 45, 42, 40, 38, 36, 34],
    cmfList: [
      { loop: "INPEXS4-CEMD", name: "常压塔顶系统", red: 6, amber: 4, yellow: 3, green: 8, blue: 21, barrier: "琥珀色" },
      { loop: "INPEXS4-OVHD", name: "塔顶管线", red: 4, amber: 3, yellow: 2, green: 6, blue: 18, barrier: "琥珀色" },
      { loop: "INPEXS4-REFLUX", name: "回流罐", red: 3, amber: 2, yellow: 1, green: 5, blue: 14, barrier: "红色" },
      { loop: "INPEXGIL-CTJ1", name: "汽油精制", red: 2, amber: 1, yellow: 1, green: 4, blue: 9, barrier: "绿色" },
      { loop: "INPEXS4-DIST-LOAD", name: "常压馏出", red: 1, amber: 1, yellow: 0, green: 3, blue: 7, barrier: "绿色" }
    ]
  },

  /* ---------------- 其它列表 ---------------- */
  components: [
    { name: "T-101 顶部封头", type: "部件", loop: "INPEXS4-CEMD", fm: "老化相关", critical: "M", rbi: "已实施" },
    { name: "E-102A 壳体", type: "部件", loop: "INPEXS4-CEMD", fm: "老化相关", critical: "MH", rbi: "已实施" },
    { name: "P-204 塔顶管线", type: "部件", loop: "INPEXS4-CEMD", fm: "非老化相关", critical: "L", rbi: "已实施" },
    { name: "E-104 管束", type: "部件", loop: "INPEXS4-OVHD", fm: "老化相关", critical: "M", rbi: "实施中" }
  ],

  /* ============================================================
     条件历史（eCH）—— Episode 1 的移动端检验工作流
     ============================================================ */
  echTemplates: ['外部检验模板', '内部检验模板', '腐蚀检验模板', '默认模板'],
  echSteps: ['检验范围', '检验数据', '图纸标注', 'CARE', '叙述', '审批'],

  echs: [
    {
      id: 'ECH-0001285', equipment: 'E000199', conditionDate: '2020-01-26', event: '检验',
      description: '外部目视检验', status: '草稿', template: '外部检验模板',
      scope: 'INSP007511', scopeDesc: '外部检验 — 2020-08-21',
      narrative: '', cares: [], annotations: [],
      approvedBy: null, approvedAt: null,
      rows: {
        done: [
          { code: 'VISUAL', value: 'YES', part: 'PIPE', chk: true },
          { code: 'ULTRASONIC', value: 'YES', part: 'PIPE' }
        ],
        found: [
          { code: 'DETERIORATED COATING', value: '5-20%', part: 'PIPE', ob: 'OB1' }
        ],
        planned: [
          { code: 'REPLACE COATING', value: 'YES', part: 'PIPE' }
        ]
      },
      sections: {
        done: { planned: true, part: '管道', method: '外部目视', date: '2020-01-26', value: true },
        found: { what: '涂层劣化 5–20%（管道外表面）', photo: true, severity: '中', remark: '局部锈蚀，未见明显减薄' },
        action: { action: '更换管道涂层', priority: '中', remark: '' }
      }
    },
    {
      id: 'ECH-0001271', equipment: 'E000199', conditionDate: '2019-08-05', event: '检验',
      description: '外部目视检验', status: '已批准', template: '外部检验模板',
      scope: 'INSP007569', scopeDesc: '外部检验 — 2024-04-30',
      narrative: '已完成外部目视检验，涂层总体状况良好，局部补漆。', cares: ['CARE-000441'], annotations: [],
      approvedBy: '德弗里斯', approvedAt: '2019-08-07 10:12',
      rows: {
        done: [{ code: 'VISUAL', value: 'YES', part: 'SHELL', chk: true }],
        found: [{ code: 'DETERIORATED COATING', value: '5-20%', part: 'SHELL', ob: 'OB1' }],
        planned: [{ code: 'REPAIR', value: 'YES', part: 'SHELL' }]
      },
      sections: {
        done: { planned: true, part: '壳体', method: '外部目视', date: '2019-08-05', value: true },
        found: { what: '局部涂层起皮', photo: true, severity: '低', remark: '' },
        action: { action: '补涂', priority: '低', remark: '' }
      }
    }
  ],

  careSeq: 442,
  cares: [
    { id: 'CARE-000441', equipment: 'E000199', ech: 'ECH-0001271', planCode: 'BOPE790175', desc: '补涂 — 局部涂层起皮', status: '已批准', created: '2019-08-05', by: '德弗里斯', approvedBy: '自动批准' }
  ],

  /* ============================================================
     测量集配置（Episode 2 的测量集构建器）
     ============================================================ */
  msetCriteria: {
    dueWithinYears: 10,
    useDue: true,
    useRate: true,
    minRate: 0.1,
    useNeverMeasured: false,
    perfTarget: 25
  }
};

/* ===== C005 真实台账数据（来源：万华宁波造气装置 腐蚀回路台账） ===== */
DB.loopLedger = {
 "id": "C005",
 "seq": "WHNB-R03-0054-2022-",
 "name": "合成气出水洗塔T0701至变换1#气液分离器V0901及V09201",
 "plant": "宁波造气装置",
 "process": "宁波造气装置气化工序",
 "pfd": "0710",
 "members": [
  {
   "tag": "T0701A顶部",
   "name": "水洗塔",
   "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀， Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "2023年",
   "caseIssue": "内壁耐蚀层点蚀",
   "caseFix": "补焊",
   "note": ""
  },
  {
   "tag": "T0701B顶部",
   "name": "水洗塔",
   "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀， Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "T0701C顶部",
   "name": "水洗塔",
   "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀， Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "450-PG-0704A-C5B-H80",
   "name": "T0701A塔顶管道",
   "material": "20G",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": "高温H2S/H2腐蚀 腐蚀速率难以预估"
  },
  {
   "tag": "450-PG-0704B-C5B-H80",
   "name": "T0701B塔顶管道",
   "material": "20G",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "450-PG-0704C-C5B-H80",
   "name": "T0701C塔顶管道",
   "material": "20G",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "650-PG-0705-C5B-H80",
   "name": "去V0901总管",
   "material": "20G",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "600-PG-0901-C3B-H",
   "name": "进V0901管道",
   "material": "20G",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0901",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "干燥：用热氮气（露点≤-40℃）吹扫至设备完全干燥，避免湿气残留。",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "V0901",
   "name": "1#气液分离器",
   "material": "13MnNiMoNbR+00Cr19Ni10",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0901",
   "mech": "Cl-点蚀 Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂  CUI",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "600-PG-0902-C3B-H",
   "name": "V0901出口管道",
   "material": "20G",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0901",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "400-PG-0903-C3B-H",
   "name": "未变换气去E0908管道",
   "material": "20G",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0903",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "E0908管程",
   "name": "3#低压发生器",
   "material": "16MrR+304L",
   "temp": "239/210",
   "riskEval": "Ⅲ",
   "pfd": "0903",
   "mech": "Cl-点蚀 Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂  CUI",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "涡流",
     "freq": "每次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "400-PG-0930-E4E-H",
   "name": "E0908出口去V0905管道",
   "material": "304L",
   "temp": "210",
   "riskEval": "Ⅲ",
   "pfd": "0903",
   "mech": "Cl-点蚀 Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂  CUI",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "400-PG-0904-C3B-H",
   "name": "未变换气去E0901管道",
   "material": "20G",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0902",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "400-PG-0905-C3B-H",
   "name": "未变换气去E0904管道",
   "material": "",
   "temp": "",
   "riskEval": "",
   "pfd": "",
   "mech": "",
   "iow": "",
   "daily": [],
   "major": [],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "200-PG-0909-C3B-H",
   "name": "E0901管程进出口旁路管道",
   "material": "20G",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0902",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "E0901管程",
   "name": "原料气预热器",
   "material": "管箱15CrMo 管板15CrMo对焊S32168 换热管S32168",
   "temp": "305",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀， Cl-应力腐蚀开裂 连多硫酸应力腐蚀开裂 CUI",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "涡流",
     "freq": "每次大修"
    },
    {
     "name": "PT",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "400-PG-0910-C1C-H",
   "name": "E0901出口管道去R0901",
   "material": "15CrMo",
   "temp": "305",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "200-PG-0906-C3B-H",
   "name": "E0901出口管道去E0913",
   "material": "20G",
   "temp": "305",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "E0913管程",
   "name": "开工蒸汽加热器",
   "material": "15CrMo",
   "temp": "进40/出350",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "IRIS",
     "freq": "每两次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  },
  {
   "tag": "200-PG-0907-C3B-H",
   "name": "E0913出口管道回PG-0910",
   "material": "20G",
   "temp": "305",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀 CUI 高温H2S/H2腐蚀",
   "iow": "前端灰水PH控制,及Cl-控制",
   "daily": [],
   "major": [
    {
     "name": "内部目视检查",
     "freq": "每1次大修"
    },
    {
     "name": "大修测厚",
     "freq": "每1次大修"
    },
    {
     "name": "CUI 检查",
     "freq": "每4年"
    }
   ],
   "startup": "",
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
   "note": ""
  }
 ]
};
DB.loops.push({
  id: 'C005',
  name: '合成气出水洗塔 T0701 至变换 1# 气液分离器 V0901 及 V09201',
  parent: '宁波造气装置', product: 'C005',
  hierarchy: '万华化学（宁波）/ 造气装置 / 气化工序',
  active: true, effective: '', area: '气化工序', color: '#4f8f45',
  connected: '—', material: '复合板 SA387Gr11CL2+00Cr17Ni14Mo2 / 20G / 304L / 15CrMo',
  dms: null, barriers: null, status: '台账导入', modified: '2026-12-11 由台账导入',
  ledger: true
});

export default DB;
