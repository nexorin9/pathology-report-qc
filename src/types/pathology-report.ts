/**
 * 病理报告数据模型
 * 对应「三段式」结构：肉眼所见 → 镜下所见 → 诊断结论
 */

export interface PathologyReport {
  /** 报告唯一标识 */
  id: string;
  /** 患者ID */
  patientId: string;
  /** 报告日期 */
  reportDate: string;
  /** 肉眼描述（大体观察） */
  grossDescription: string;
  /** 镜下描述（显微镜观察） */
  microscopicDescription: string;
  /** 诊断结论 */
  diagnosisConclusion: string;
  /** 标本类型 */
  specimenType: string;
  /** 报告医师 */
  reportingPathologist: string;
  /** 额外字段（用于扩展） */
  extra?: Record<string, string>;
}

export interface LoaderResult {
  /** 成功加载的报告列表 */
  reports: PathologyReport[];
  /** 加载错误列表 */
  errors: LoadError[];
  /** 加载摘要 */
  summary: LoadSummary;
}

export interface LoadError {
  /** 行号 */
  row: number;
  /** 错误消息 */
  message: string;
  /** 原始行数据 */
  rawData?: string;
}

export interface LoadSummary {
  /** 总记录数 */
  total: number;
  /** 成功数 */
  success: number;
  /** 失败数 */
  failed: number;
}
