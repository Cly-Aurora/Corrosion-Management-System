/* ============================================================
   真实台账数据 —— 万华化学（宁波）造气装置 · C005 腐蚀回路
   来源：设备数据&管道数据导入表-内部公开-C005腐蚀回路.xlsx
   ============================================================ */

const DB = {
  user: "卢克·古罗塔",
  site: "万华化学（宁波）",
  plant: "宁波造气装置",
  unit: "宁波造气装置气化工序",
  orgPath: ["万华化学（宁波）", "宁波造气装置", "宁波造气装置气化工序"],
  mechanisms: [],
  mechanismMeta: { standard: "GB/T 30579-2022", categories: [], aliases: {} },

  /* ---------------- 设备与管道（20 项，来自《设备数据》《管道数据》） ---------------- */
  equipment: [
  {
    "id": "T0701A",
    "short": "水洗塔T0701A",
    "group": "塔类",
    "sapType": "筛板塔",
    "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
    "start": "2010-06-01",
    "active": true,
    "status": "在役",
    "sap": "10003649",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0707_气化",
    "description": "水洗塔T0701A（筛板塔，单层+焊接衬里）",
    "reason": "容器类别 Ⅱ",
    "critical": "容器 Ⅱ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "大连冰山集团金州重型机器有限公司",
    "mfr": "大连冰山集团金州重型机器有限公司",
    "partNo": "容2MS浙BJ4434",
    "serial": "712-127-1",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2020-01-03 · RD-2023-08535",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239.23",
    "ca": "0",
    "insulation": "硅酸铝 100mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": false,
    "section": "0707_气化"
  },
  {
    "id": "T0701B",
    "short": "水洗塔T0701B",
    "group": "塔类",
    "sapType": "筛板塔",
    "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
    "start": "2010-06-02",
    "active": true,
    "status": "在役",
    "sap": "10003650",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0708_气化",
    "description": "水洗塔T0701B（筛板塔，单层+焊接衬里）",
    "reason": "容器类别 Ⅱ",
    "critical": "容器 Ⅱ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "大连冰山集团金州重型机器有限公司",
    "mfr": "大连冰山集团金州重型机器有限公司",
    "partNo": "容2MS浙BJ4435",
    "serial": "712-127-2",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2024-01-31 · RD-2023-08480",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239.23",
    "ca": "0",
    "insulation": "硅酸铝 100mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": false,
    "section": "0708_气化"
  },
  {
    "id": "T0701C",
    "short": "水洗塔T0701C",
    "group": "塔类",
    "sapType": "筛板塔",
    "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
    "start": "2010-06-03",
    "active": true,
    "status": "在役",
    "sap": "10003651",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_气化",
    "description": "水洗塔T0701C（筛板塔，单层+焊接衬里）",
    "reason": "容器类别 Ⅱ",
    "critical": "容器 Ⅱ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "大连冰山集团金州重型机器有限公司",
    "mfr": "大连冰山集团金州重型机器有限公司",
    "partNo": "容2MS浙BJ4436",
    "serial": "712-127-3",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2024-06-30 · RD-2019-06500",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239.23",
    "ca": "0",
    "insulation": "硅酸铝 100mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": false,
    "section": "0709_气化"
  },
  {
    "id": "V0901",
    "short": "1#气液分离器",
    "group": "容器类",
    "sapType": "其他容器",
    "material": "13MnNiMoNbR+00Cr19Ni10",
    "start": "2010-12-01",
    "active": true,
    "status": "在役",
    "sap": "10003804",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "1#气液分离器（其他容器，单层+焊接衬里）",
    "reason": "容器类别 Ⅲ",
    "critical": "容器 Ⅲ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "青岛软控重工有限公司",
    "mfr": "青岛软控重工有限公司",
    "partNo": "容3MS浙BJ4592",
    "serial": "R09-72",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-12-31 · RD-2019-06518",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239",
    "ca": "0",
    "insulation": "硅酸铝 100mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": false,
    "section": "0709_变换一期"
  },
  {
    "id": "E0908",
    "short": "3#低压发生器",
    "group": "换热设备类",
    "sapType": "U型管式换热器",
    "material": "16MnR / 304L",
    "start": "2010-12-01",
    "active": true,
    "status": "在役",
    "sap": "10003791",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "3#低压发生器（U型管式换热器，单层）",
    "reason": "容器类别 Ⅲ",
    "critical": "容器 Ⅲ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "南京宝色股份公司",
    "mfr": "南京宝色股份公司",
    "partNo": "容3ME浙BJ4583",
    "serial": "09R125",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-12-31 · RD-2019-06525",
    "designP": "1.2",
    "designT": "210",
    "workP": "1",
    "workT": "132/185",
    "ca": "壳体0 管程3",
    "insulation": "岩棉/硅酸铝 壳体110 管90mm",
    "medium": "锅炉水 / 未变换气",
    "riskEval": "Ⅲ",
    "isPipe": false,
    "section": "0709_变换一期"
  },
  {
    "id": "E0901",
    "short": "原料气预热器",
    "group": "换热设备类",
    "sapType": "U型管式换热器",
    "material": "15CrMoR / S32168",
    "start": "2016-12-31",
    "active": true,
    "status": "在役",
    "sap": "10726520",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "原料气预热器（U型管式换热器，管板堆焊，其余部位单层）",
    "reason": "容器类别 Ⅱ",
    "critical": "容器 Ⅱ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "江苏中圣",
    "mfr": "江苏中圣",
    "partNo": "容15浙BJ21114(22)",
    "serial": "Y15-033",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2022-01-12 · RD-2022-00664",
    "designP": "6.9",
    "designT": "480",
    "workP": "6.2",
    "workT": "420/355.28",
    "ca": "壳体6 管程6",
    "insulation": "硅酸铝 壳体130 管程110mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅳ",
    "isPipe": false,
    "section": "0709_变换一期"
  },
  {
    "id": "E0913",
    "short": "开工蒸汽加热器",
    "group": "换热设备类",
    "sapType": "固定管板式换热器",
    "material": "15CrMoR / 15CrMo",
    "start": "2010-12-01",
    "active": true,
    "status": "在役",
    "sap": "10003794",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "开工蒸汽加热器（固定管板式换热器，单层+焊接衬里）",
    "reason": "容器类别 Ⅱ",
    "critical": "容器 Ⅱ 类",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "上海龙杰机械装备有限公司",
    "mfr": "上海龙杰机械装备有限公司",
    "partNo": "容2ME浙BJ3721",
    "serial": "LJ2009-140",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-12-31 · RD-2019-06493",
    "designP": "4.4",
    "designT": "430",
    "workP": "4",
    "workT": "400/280",
    "ca": "3",
    "insulation": "硅酸铝 壳体120 管程110mm",
    "medium": "中压蒸汽 / 合成气",
    "riskEval": "Ⅳ",
    "isPipe": false,
    "section": "0709_变换一期"
  },
  {
    "id": "450-PG-0704A-C5B-H80",
    "short": "T0701A塔顶管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "符合要求",
    "sap": "1675750078",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0707_气化",
    "description": "T0701A塔顶管道（DN450 × 28mm，长 12.3m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "J330285E022",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90663",
    "designP": "7.15",
    "designT": "270",
    "workP": "6.5",
    "workT": "240",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0707_气化"
  },
  {
    "id": "450-PG-0704B-C5B-H80",
    "short": "T0701B塔顶管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750077",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0708_气化",
    "description": "T0701B塔顶管道（DN450 × 28mm，长 2.1m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90653",
    "designP": "7.15",
    "designT": "270",
    "workP": "6.5",
    "workT": "240",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0708_气化"
  },
  {
    "id": "450-PG-0704C-C5B-H80",
    "short": "T0701C塔顶管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750077",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_气化",
    "description": "T0701C塔顶管道（DN450 × 28mm，长 32.9m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90574",
    "designP": "7.15",
    "designT": "270",
    "workP": "6.5",
    "workT": "249",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_气化"
  },
  {
    "id": "650-PG-0705-C5B-H80",
    "short": "去V0901总管",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750541",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0710_气化",
    "description": "去V0901总管（DN600 × 28mm，长 121.4m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90574",
    "designP": "7.15",
    "designT": "270",
    "workP": "6.5",
    "workT": "240",
    "ca": "6",
    "insulation": "岩棉 80mm",
    "medium": "合成气（含H2S/NH3/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0710_气化"
  },
  {
    "id": "600-PG-0901-C3B-H",
    "short": "进V0901管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750081",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "进V0901管道（DN600 × 34mm，长 179.6m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90536",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.5",
    "workT": "240",
    "ca": "1.5",
    "insulation": "岩棉 80mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "600-PG-0902-C3B-H",
    "short": "V0901出口管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750080",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "V0901出口管道（DN600 × 28mm，长 9.4m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-87346",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239",
    "ca": "1.5",
    "insulation": "岩棉 80mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "400-PG-0903-C3B-H",
    "short": "未变换气去E0908管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750079",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "未变换气去E0908管道（DN400 × 20mm，长 35.6m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90020",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "400-PG-0930-E4E-H",
    "short": "E0908出口去V0905管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "304L",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675749806",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "E0908出口去V0905管道（DN400 × 22mm，长 7.9m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-89993",
    "designP": "6.9",
    "designT": "250",
    "workP": "6.1",
    "workT": "210",
    "ca": "0",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "400-PG-0904-C3B-H",
    "short": "未变换气去E0901管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750145",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "未变换气去E0901管道（DN400 × 20mm，长 13.2m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-89992",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "200-PG-0909-C3B-H",
    "short": "E0901管程进出口旁路管道",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750143",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "E0901管程进出口旁路管道（DN200 × 10mm，长 6.7m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90510",
    "designP": "6.9",
    "designT": "270",
    "workP": "6.26",
    "workT": "239",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅲ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "400-PG-0910-C1C-H",
    "short": "E0901出口管道去R0901",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "15CrMo",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750143",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "E0901出口管道去R0901（DN400 × 17mm，长 11.4m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90648",
    "designP": "6.9",
    "designT": "330",
    "workP": "6.2",
    "workT": "305",
    "ca": "1.5",
    "insulation": "岩棉 90mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅳ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "200-PG-0906-C3B-H",
    "short": "E0901出口管道去E0913",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750144",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "E0901出口管道去E0913（DN200 × 13mm，长 3.9m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90621",
    "designP": "6.9",
    "designT": "270",
    "workP": "0.4",
    "workT": "40",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅳ",
    "isPipe": true,
    "section": "0709_变换一期"
  },
  {
    "id": "200-PG-0907-C3B-H",
    "short": "E0913出口管道回PG-0910",
    "group": "工艺管道",
    "sapType": "GC1",
    "material": "20G",
    "start": "2010-10-01",
    "active": true,
    "status": "限压运行",
    "sap": "1675750144",
    "hierarchy": "宁波造气装置 / 宁波造气装置气化工序 / 宁波造气装置气化工序_0709_变换一期",
    "description": "E0913出口管道回PG-0910（DN200 × 10mm，长 25.2m）",
    "reason": "压力管道全面检验",
    "critical": "GC1",
    "hemp": true,
    "performRbi": true,
    "spare": false,
    "manufacturer": "中国化学工程第三建设有限公司",
    "mfr": "中国化学工程第三建设有限公司",
    "partNo": "管30浙B00192(18)",
    "serial": "",
    "supplier": "华陆工程科技有限责任公司",
    "purchased": "",
    "jurisdiction": "宁波市特种设备检验研究院",
    "longitude": "",
    "latitude": "",
    "lastModified": "2019-11-30 · DD-2019-90623",
    "designP": "6.9",
    "designT": "375",
    "workP": "0.4",
    "workT": "300",
    "ca": "1.5",
    "insulation": "岩棉 70mm",
    "medium": "未变换气（含H2S/H2O）",
    "riskEval": "Ⅳ",
    "isPipe": true,
    "section": "0709_变换一期"
  }
],

  /* ---------------- 检验计划（来自 C005 检验任务） ---------------- */
  schedules: [
    { id: "TASK-C005-01", type: "检验", next: "2026-06-30", desc: "T0701A/B/C 顶部内壁点蚀定点测厚与涡流检测", circuit: "C005", pending: "在期", category: "Cl-点蚀", last: "2024-06-30", status: "在期", diff: 0, interval: "每1次大修" },
    { id: "TASK-C005-02", type: "检验", next: "2026-12-20", desc: "E0901 管程 Cl⁻ 点蚀加密测厚（IOW 偏离触发提前）", circuit: "C005", pending: "待确认", category: "Cl-点蚀", last: "2022-01-12", status: "待确认", diff: 0, interval: "每1次大修" },
    { id: "TASK-C005-03", type: "检验", next: "2025-11-30", desc: "600-PG-0901~0902 管线保温层下腐蚀抽检与测厚", circuit: "C005", pending: "超期", category: "CUI", last: "2019-11-30", status: "超期", diff: 0, interval: "每4年" },
    { id: "TASK-C005-04", type: "检验", next: "2026-10-15", desc: "450-PG-0704A~C 及 E0913 高温段壁厚普查", circuit: "C005", pending: "已闭环", category: "高温H2S/H2腐蚀", last: "2026-10-15", status: "已闭环", diff: 0, interval: "每1次大修" }
  ],

  /* ---------------- 条件历史（检验记录 eCH） ---------------- */
  conditionHistory: [
    { id: "ECH-0001285", date: "2026-10-15", event: "检验", desc: "450-PG-0704A~C 高温段壁厚普查", scope: "TASK-C005-04", status: "已批准", by: "古罗塔" }
  ],

  /* ---------------- 回路（由 C005 台账承载） ---------------- */
  circuits: [
    { id: "C005", name: "合成气出水洗塔T0701至变换1#气液分离器V0901及V09201", equipment: "T0701A", cmls: 21,
      material: "SA387Gr11CL2+00Cr17Ni14Mo2 / 20G / 15CrMo / 304L", strategy: "腐蚀减薄检验", intervalFactor: 1.0, suggestedCr: 0.10,
      eva: false, tubes: 0, status: "启用", lastModified: "2026-12-11 由台账导入" }
  ],

  /* ---------------- 监测点（C005 设备与管道测厚点） ---------------- */
  cmls: [
    { name: "CML-T0701A-01", desc: "T0701A 顶部封头耐蚀层测厚", type: "壁厚", drain: "", renewal: 92.0, method: "超声测厚", measuredJit: "", charTk: 95.0, position: "顶部", maxCr: 0.10, lastDate: "2020-01-03", lastValue: 94.6, drawing: "WHNB-R03-0054", evaRow: 1, evaCol: 1, status: "已测量" },
    { name: "CML-V0901-01", desc: "V0901 1#气液分离器筒体测厚", type: "壁厚", drain: "", renewal: 66.0, method: "超声测厚", measuredJit: "", charTk: 69.0, position: "筒体", maxCr: 0.08, lastDate: "2019-12-31", lastValue: 68.4, drawing: "WHNB-R03-0054", evaRow: 1, evaCol: 2, status: "已测量" },
    { name: "CML-E0901-01", desc: "E0901 原料气预热器管箱/管板测厚", type: "壁厚", drain: "", renewal: 44.0, method: "超声测厚", measuredJit: "", charTk: 50.0, position: "管箱", maxCr: 0.15, lastDate: "2022-01-12", lastValue: 48.9, drawing: "WHNB-R03-0054", evaRow: 1, evaCol: 3, status: "已测量" },
    { name: "CML-PG0704A-01", desc: "450-PG-0704A-C5B-H80 塔顶管道测厚", type: "壁厚", drain: "", renewal: 26.5, method: "超声测厚", measuredJit: "", charTk: 28.0, position: "弯头", maxCr: 0.12, lastDate: "2019-11-30", lastValue: 27.3, drawing: "WHNB-R03-0054", evaRow: 2, evaCol: 1, status: "已测量" },
    { name: "CML-PG0901-01", desc: "600-PG-0901-C3B-H 进V0901管道测厚", type: "壁厚", drain: "", renewal: 32.5, method: "超声测厚", measuredJit: "", charTk: 34.0, position: "直管段", maxCr: 0.11, lastDate: "2019-11-30", lastValue: 33.4, drawing: "WHNB-R03-0054", evaRow: 2, evaCol: 2, status: "已测量" },
    { name: "CML-PG0910-01", desc: "400-PG-0910-C1C-H E0901出口高温管道测厚", type: "壁厚", drain: "", renewal: 15.5, method: "超声测厚", measuredJit: "", charTk: 17.0, position: "三通", maxCr: 0.14, lastDate: "2019-11-30", lastValue: 16.4, drawing: "WHNB-R03-0054", evaRow: 2, evaCol: 3, status: "已测量" }
  ],

  /* ---------------- 测量集 ---------------- */
  measurementSets: [
    { id: "MSET-C005-2026", desc: "C005 高温段壁厚普查测厚", status: "已计算", created: "2026-10-15 09:10", by: "古罗塔", imported: "2026-10-15", technician: "宁波特检院", updatedBy: "古罗塔" }
  ],

  /* ---------------- 腐蚀回路（仅真实台账回路 C005） ---------------- */
  loops: [],

  dms: [
    { code: "Cl-点蚀", name: "Cl⁻ 点蚀（局部减薄）", category: "内部减薄", mitigated: 0.10, unmitigated: 0.22, strategy: "超声测厚 / 涡流", mii: "每1次大修", actualCr: 0.10, circuit: "C005", taskStatus: "待确认", note: "受前端灰水 pH 与 Cl⁻ IOW 控制。" },
    { code: "CUI", name: "保温层下腐蚀（CUI）", category: "外部减薄", mitigated: 0.08, unmitigated: 0.18, strategy: "超声测厚 / 目视", mii: "每4年", actualCr: 0.08, circuit: "C005", taskStatus: "超期", note: "600-PG-0901~0902 管线保温抽检超期。" },
    { code: "高温H2S/H2腐蚀", name: "高温 H₂S/H₂ 腐蚀", category: "内部减薄", mitigated: 0.12, unmitigated: 0.25, strategy: "相控阵 / 超声测厚", mii: "每1次大修", actualCr: 0.12, circuit: "C005", taskStatus: "已闭环", note: "台账备注：高温H2S/H2腐蚀速率难以预估。" }
  ],

  iows: [],

  rbi: [],

  /* ---------------- 看板（基于 C005 真实台账统计） ---------------- */
  dash: {
    kpi: { inTime: 1, overdue: 1, pendingConfirm: 1, closed: 1, uncovered: 0 },
    mechCoverage: [
      { label: 'Cl⁻ 点蚀', inTime: 1, overdue: 0, pendingConfirm: 1, closed: 0 },
      { label: '保温层下腐蚀（CUI）', inTime: 0, overdue: 1, pendingConfirm: 0, closed: 0 },
      { label: '高温 H₂S/H₂ 腐蚀', inTime: 0, overdue: 0, pendingConfirm: 0, closed: 1 }
    ],
    dmTable: [
      { name: 'Cl-点蚀', count: 20 },
      { name: 'CUI（保温层下腐蚀）', count: 17 },
      { name: '高温H2S/H2腐蚀', count: 13 }
    ],
    groupCoverage: {
      labels: ["塔类 (T0701)", "容器类 (V0901)", "换热设备类 (E0901/08/13)", "工艺管道 (GC1)"],
      series: [
        { name: "在期", color: "#7cb342", values: [1, 0, 0, 0] },
        { name: "已闭环", color: "#5b9bd5", values: [0, 0, 1, 1] },
        { name: "待确认", color: "#e8a33d", values: [0, 0, 1, 0] },
        { name: "超期", color: "#c0504d", values: [0, 0, 0, 1] }
      ]
    },
    trend: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1],
    cmfList: [
      { loop: "C005", name: "合成气出水洗塔T0701至变换1#气液分离器V0901及V09201", dms: 3, inTime: 1, overdue: 1, pendingConfirm: 1, closed: 1, status: "超期" }
    ]
  },

  /* ---------------- 部件（来自 C005 回路成员 21 项） ---------------- */
  components: [],

  echTemplates: ['外部检验模板', '内部检验模板', '腐蚀检验模板'],
  echSteps: ['检验范围', '检验数据', '图纸标注', '叙述', '审批'],
  echs: [
    {
      id: 'ECH-0001285', equipment: '450-PG-0704A-C5B-H80', conditionDate: '2026-10-15', event: '检验',
      description: '450-PG-0704A~C 高温段壁厚普查', status: '已批准', template: '腐蚀检验模板',
      scope: 'TASK-C005-04', scopeDesc: '高温H2S/H2腐蚀壁厚普查',
      narrative: '已完成 450-PG-0704A~C 及 E0913 高温段超声测厚，未见超标减薄。', cares: [], annotations: [],
      approvedBy: '古罗塔', approvedAt: '2026-10-15 16:30',
      rows: {
        done: [{ code: 'ULTRASONIC', value: 'YES', part: 'PIPE', chk: true }],
        found: [{ code: 'THICKNESS NORMAL', value: '27.3mm', part: 'PIPE', ob: 'OB1' }],
        planned: []
      },
      sections: {
        done: { planned: true, part: '管道', method: '超声测厚', date: '2026-10-15', value: true },
        found: { what: '壁厚实测 27.3 mm（名义 28 mm）', photo: false, severity: '低', remark: '在正常腐蚀裕量范围内' }
      }
    }
  ],
  cares: [],
  msetCriteria: { dueWithinYears: 10, useDue: true, useRate: true, minRate: 0.1, useNeverMeasured: false, perfTarget: 25 }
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
   "mech": "Cl-点蚀",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "T0701B顶部",
   "name": "水洗塔",
   "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "T0701C顶部",
   "name": "水洗塔",
   "material": "SA387Gr11CL2+00Cr17Ni14Mo2",
   "temp": "239.01",
   "riskEval": "Ⅲ",
   "pfd": "0710",
   "mech": "Cl-点蚀",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "V0901",
   "name": "1#气液分离器",
   "material": "13MnNiMoNbR+00Cr19Ni10",
   "temp": "239",
   "riskEval": "Ⅲ",
   "pfd": "0901",
   "mech": "Cl-点蚀 CUI",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "E0908管程",
   "name": "3#低压发生器",
   "material": "16MrR+304L",
   "temp": "239/210",
   "riskEval": "Ⅲ",
   "pfd": "0903",
   "mech": "Cl-点蚀 CUI",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "400-PG-0930-E4E-H",
   "name": "E0908出口去V0905管道",
   "material": "304L",
   "temp": "210",
   "riskEval": "Ⅲ",
   "pfd": "0903",
   "mech": "Cl-点蚀 CUI",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  },
  {
   "tag": "E0901管程",
   "name": "原料气预热器",
   "material": "管箱15CrMo 管板15CrMo对焊S32168 换热管S32168",
   "temp": "305",
   "riskEval": "Ⅳ",
   "pfd": "0904",
   "mech": "Cl-点蚀 CUI",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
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
   "caseTime": "",
   "caseIssue": "",
   "caseFix": "",
  }
 ],
 "iows": [
  {
   "id": "IOW-C005-01",
   "variable": "前端灰水 pH",
   "unit": "pH",
   "tag": "PI-0701",
   "value": "6.1",
   "tMin": "6.5",
   "tMax": "8.5",
   "iMin": "5.5",
   "iMax": "",
   "exceedCount": 3,
   "cumHours": "4.5 小时",
   "status": "偏离",
   "linkedDms": ["Cl-点蚀"]
  },
  {
   "id": "IOW-C005-02",
   "variable": "前端灰水 Cl⁻ 浓度",
   "unit": "mg/L",
   "tag": "AI-0702",
   "value": "38",
   "tMin": "",
   "tMax": "50",
   "iMin": "",
   "iMax": "100",
   "exceedCount": 0,
   "cumHours": "0 小时",
   "status": "正常",
   "linkedDms": ["Cl-点蚀"]
  }
 ],
 "tasks": [
  {
   "id": "TASK-C005-01",
   "loopId": "C005",
   "assetIds": ["T0701A", "T0701B", "T0701C"],
   "componentTags": ["T0701A顶部", "T0701B顶部", "T0701C顶部"],
   "dm": "Cl-点蚀",
   "desc": "T0701A/B/C 顶部内壁点蚀定点测厚与涡流检测",
   "method": "超声测厚 / 涡流",
   "interval": "每1次大修",
   "dueDate": "2026-06-30",
   "doneDate": "",
   "ech": "",
   "status": "在期"
  },
  {
   "id": "TASK-C005-02",
   "loopId": "C005",
   "assetIds": ["E0901"],
   "componentTags": ["E0901管程"],
   "dm": "Cl-点蚀",
   "desc": "E0901 管程 Cl⁻ 点蚀加密测厚（IOW 偏离触发提前）",
   "method": "超声测厚",
   "interval": "每1次大修",
   "dueDate": "2026-12-20",
   "doneDate": "",
   "ech": "",
   "status": "待确认"
  },
  {
   "id": "TASK-C005-03",
   "loopId": "C005",
   "assetIds": ["600-PG-0901-C3B-H", "600-PG-0902-C3B-H"],
   "componentTags": ["600-PG-0901-C3B-H", "600-PG-0902-C3B-H"],
   "dm": "CUI",
   "desc": "600-PG-0901~0902 管线保温层下腐蚀抽检与测厚",
   "method": "超声测厚 / 目视",
   "interval": "每4年",
   "dueDate": "2025-11-30",
   "doneDate": "",
   "ech": "",
   "status": "超期"
  },
  {
   "id": "TASK-C005-04",
   "loopId": "C005",
   "assetIds": ["450-PG-0704A-C5B-H80", "450-PG-0704B-C5B-H80", "450-PG-0704C-C5B-H80", "E0913"],
   "componentTags": ["450-PG-0704A-C5B-H80", "450-PG-0704B-C5B-H80", "450-PG-0704C-C5B-H80", "E0913管程"],
   "dm": "高温H2S/H2腐蚀",
   "desc": "450-PG-0704A~C 及 E0913 高温段壁厚普查",
   "method": "相控阵 / 超声测厚",
   "interval": "每1次大修",
   "dueDate": "2026-10-15",
   "doneDate": "2026-10-15",
   "ech": "ECH-0001285",
   "status": "已闭环"
  }
 ]
};
DB.loops.push({
  id: 'C005',
  name: '合成气出水洗塔 T0701 至变换 1# 气液分离器 V0901 及 V09201',
  parent: '宁波造气装置', product: 'C005',
  hierarchy: '万华化学（宁波）/ 宁波造气装置 / 宁波造气装置气化工序',
  active: true, effective: '2010-06-01', area: '气化工序', color: '#4f8f45',
  connected: '—', material: 'SA387Gr11CL2+00Cr17Ni14Mo2 / 20G / 15CrMo / 304L',
  dms: 3, status: '超期', modified: '2026-12-11 由台账导入',
  ledger: true
});

DB.components = DB.loopLedger.members.map(m => ({
  name: m.tag + (m.name ? '（' + m.name + '）' : ''),
  type: m.tag.includes('PG') ? '管道部件' : '设备部件',
  loop: 'C005',
  fm: m.mech || '待补充',
  critical: m.riskEval ? '风险 ' + m.riskEval : '—',
  rbi: m.temp ? m.temp + ' ℃' : '—'
}));

export default DB;
