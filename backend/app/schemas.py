"""Pydantic 数据模型：严格限定在腐蚀减薄、检验任务与 IOW 边界内。"""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field, StrictBool

IOWStatus = Literal["正常", "偏离", "越界", "未知"]
TaskStatus = Literal["待确认", "在期", "超期", "已闭环", "已驳回"]
TaskCreateStatus = Literal["待确认", "在期"]
TaskType = Literal["测厚任务", "数据核实任务"]
TriggerType = Literal[
    "IOW越界",
    "腐蚀速率突增",
    "单次壁厚骤降",
    "半寿命预警",
    "未覆盖机理",
    "人工创建",
    "腐蚀速率超阈值",
]


class IOWItem(BaseModel):
    id: str
    variable: str
    unit: str = ""
    tag: str
    value: str = ""
    tMin: str = ""
    tMax: str = ""
    iMin: str = ""
    iMax: str = ""
    exceedCount: int = 0
    cumHours: str = "0 小时"
    status: IOWStatus = "未知"
    linkedDms: list[str] = Field(default_factory=list)


class InspectionTask(BaseModel):
    id: str
    loopId: str = "C005"
    assetIds: list[str] = Field(default_factory=list)
    componentTags: list[str] = Field(default_factory=list)
    dm: str
    desc: str
    method: str
    interval: str = "每1次大修"
    dueDate: str
    doneDate: str = ""
    ech: str = ""
    status: TaskStatus = "待确认"
    measuredThickness: float | None = None
    conclusion: str = ""
    inspector: str = ""
    triggerType: TriggerType = "人工创建"
    triggerEvidence: list[dict] = Field(default_factory=list)
    taskType: TaskType = "测厚任务"
    conditionUnitIds: list[str] = Field(default_factory=list)
    returns: list[dict] = Field(default_factory=list)
    dueDateHistory: list[dict] = Field(default_factory=list)
    targetFields: list[str] = Field(default_factory=list)
    verificationResult: dict | None = None


class LoopCreatePayload(BaseModel):
    id: str
    name: str
    plant: str = "宁波造气装置"
    process: str = "气化工序"
    seq: str = ""
    material: str = ""
    description: str = ""
    processDesc: str = ""
    corrosion: str = ""
    mechanisms: list[str] = Field(default_factory=list)


class LoopMemberCreatePayload(BaseModel):
    tag: str
    name: str
    isPipe: bool = False
    partId: str | None = None
    scopeSide: str | None = None
    group: str = "容器类"
    material: str = "20G"
    temp: str = ""
    designP: str = ""
    workP: str = ""
    medium: str = ""
    nominalTk: float | None = None
    ca: str = "0"
    insulation: str = ""
    mech: str = "Cl-点蚀"
    riskEval: str = "Ⅲ"
    pwht: bool | None = None
    designLifeYears: float | None = None


class LoopMemberAttachPayload(BaseModel):
    assetId: str
    partId: str | None = None
    conditionUnitId: str | None = None


class LoopMemberAttachBatchPayload(BaseModel):
    items: list[LoopMemberAttachPayload] = Field(min_length=1)


class IOWCreatePayload(BaseModel):
    variable: str
    unit: str = ""
    tag: str
    value: str = ""
    tMin: str = ""
    tMax: str = ""
    iMin: str = ""
    iMax: str = ""
    linkedDms: list[str] = Field(default_factory=list)


class TaskCreatePayload(BaseModel):
    dm: str
    desc: str
    method: str = "超声测厚"
    dueDate: str = "2026-12-31"
    interval: str = "每1次大修"
    assetIds: list[str] = Field(default_factory=list)
    componentTags: list[str] = Field(default_factory=list)
    conditionUnitIds: list[str] = Field(default_factory=list)
    status: TaskCreateStatus = "待确认"


class LoopNarrativeUpdate(BaseModel):
    field: Literal["description", "process", "corrosion"]
    value: str = ""


class TaskClosePayload(BaseModel):
    doneDate: str = ""
    ech: str = ""
    measuredThickness: float | None = None
    conclusion: str = ""
    inspector: str = "卢克·古罗塔"
    cmlName: str = ""
    verifiedTemperatureC: float | str | None = None
    verificationNote: str | None = None
    thicknessSource: str = ""


class TaskDueDatePayload(BaseModel):
    dueDate: str
    method: str | None = None


class ConditionReviewPayload(BaseModel):
    values: dict[str, Any]


class MultiMediumReviewPayload(BaseModel):
    exists: StrictBool


class IOWValueUpdate(BaseModel):
    value: str = ""


class IOWWeekBucketPayload(BaseModel):
    label: str = ""
    week: str = ""
    span: str = ""
    dateRange: str = ""
    valid: bool | None = None
    inProgress: bool = False
    hasExcursion: bool = False
    rawMin: float | None = None
    rawMax: float | None = None
    rawLow: float | None = None
    rawHigh: float | None = None
    robustLow: float | None = None
    robustHigh: float | None = None
    samples: list[float] | None = None
    sampleCount: int | None = None


class IOWWeeklyEvaluatePayload(BaseModel):
    weeklySeries: list[IOWWeekBucketPayload] = Field(default_factory=list)
    tMin: str | None = None
    tMax: str | None = None
    iMin: str | None = None
    iMax: str | None = None


class TaskDismissPayload(BaseModel):
    reason: str = "工程师复核判定为误报"


class RecognizeApplyPayload(BaseModel):
    codes: list[str] = Field(default_factory=list)


MechanismAdjudicationStatus = Literal["确定", "疑似", "潜在", "排除"]
MechanismAdjudicationSource = Literal["人工", "推荐"]


class MechanismAdjudicatePayload(BaseModel):
    status: MechanismAdjudicationStatus
    reason: str
    decidedBy: str = "卢克·古罗塔"
