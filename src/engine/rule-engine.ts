/**
 * 病理报告一致性规则引擎
 * 支持三种规则类型：包含（contains）、排除（excludes）、矛盾（contradiction）
 */

import { readFile } from 'fs/promises';
import { resolve } from 'path';
import type {
  PathologyReport,
} from '../types/pathology-report.js';
import type {
  ValidationRule,
  ValidationResult,
  Severity,
} from '../types/validation-rule.js';
import { existsSync } from 'fs';

/**
 * 规则引擎类
 * 负责加载规则集并对病理报告进行一致性校验
 */
export class RuleEngine {
  private rules: ValidationRule[] = [];
  private rulesDir: string;

  constructor(rulesDir: string = './rules') {
    this.rulesDir = rulesDir;
  }

  /**
   * 从 JSON 文件加载规则集
   * @param filePath 规则文件路径（绝对路径或相对于 rulesDir 的路径）
   */
  async loadRules(filePath: string): Promise<void> {
    const fullPath = existsSync(filePath)
      ? filePath
      : resolve(this.rulesDir, filePath);

    const content = await readFile(fullPath, 'utf-8');
    const parsed = JSON.parse(content);

    if (Array.isArray(parsed)) {
      this.rules = parsed.filter((r) => r.enabled !== false);
    } else if (parsed.rules && Array.isArray(parsed.rules)) {
      this.rules = parsed.rules.filter((r: ValidationRule) => r.enabled !== false);
    } else {
      throw new Error(`规则文件格式错误: ${fullPath}`);
    }
  }

  /**
   * 加载内置规则（从 built-in-rules.json 加载）
   */
  async loadBuiltInRules(): Promise<void> {
    const builtInPath = resolve(this.rulesDir, 'built-in-rules.json');
    if (existsSync(builtInPath)) {
      await this.loadRules(builtInPath);
    }
  }

  /**
   * 获取当前加载的所有规则
   */
  getRules(): ValidationRule[] {
    return [...this.rules];
  }

  /**
   * 获取规则数量
   */
  getRuleCount(): number {
    return this.rules.length;
  }

  /**
   * 设置规则集（替换当前规则）
   * 用于批量测试时隔离每条规则
   */
  setRules(rules: ValidationRule[]): void {
    this.rules = rules.filter((r) => r.enabled !== false);
  }

  /**
   * 加载自定义规则文件并与当前规则合并
   * 自定义规则会覆盖同 ID 的内置规则
   * @param filePath 自定义规则文件路径
   */
  async loadAndMergeCustomRules(filePath: string): Promise<void> {
    const fullPath = existsSync(filePath)
      ? filePath
      : resolve(this.rulesDir, filePath);

    const content = await readFile(fullPath, 'utf-8');
    const parsed = JSON.parse(content);

    let customRules: ValidationRule[] = [];
    if (Array.isArray(parsed)) {
      customRules = parsed.filter((r) => r.enabled !== false);
    } else if (parsed.rules && Array.isArray(parsed.rules)) {
      customRules = parsed.rules.filter((r: ValidationRule) => r.enabled !== false);
    } else {
      throw new Error(`规则文件格式错误: ${fullPath}`);
    }

    // 按 ID 分组现有规则
    const existingById = new Map<string, ValidationRule>();
    for (const rule of this.rules) {
      existingById.set(rule.ruleId, rule);
    }

    // 合并：自定义规则覆盖同名 ID 的内置规则
    for (const customRule of customRules) {
      existingById.set(customRule.ruleId, customRule);
    }

    // 重新构建规则数组
    this.rules = Array.from(existingById.values());
  }

  /**
   * 合并内置规则和自定义规则
   * @param builtIn 内置规则
   * @param customRules 自定义规则
   * @returns 合并后的规则数组（自定义规则覆盖同名 ID）
   */
  static mergeRules(builtIn: ValidationRule[], customRules: ValidationRule[]): ValidationRule[] {
    const byId = new Map<string, ValidationRule>();
    for (const rule of builtIn) {
      byId.set(rule.ruleId, rule);
    }
    for (const rule of customRules) {
      if (rule.enabled !== false) {
        byId.set(rule.ruleId, rule);
      }
    }
    return Array.from(byId.values());
  }

  /**
   * 验证报告集
   * @param reports 病理报告列表
   * @param customRules 可选的额外规则集（与内置规则合并）
   */
  validate(reports: PathologyReport[], customRules?: ValidationRule[]): ValidationResult[] {
    const allRules = customRules
      ? [...this.rules, ...customRules.filter((r) => r.enabled !== false)]
      : this.rules;

    const results: ValidationResult[] = [];

    for (const report of reports) {
      for (const rule of allRules) {
        if (rule.enabled === false) continue;

        const violation = this.checkRule(report, rule);
        if (violation) {
          results.push(violation);
        }
      }
    }

    return results;
  }

  /**
   * 检查单条规则
   * @param report 病理报告
   * @param rule 验证规则
   */
  private checkRule(report: PathologyReport, rule: ValidationRule): ValidationResult | null {
    const { type, excludeTerms, includeTerms, targetFields } = rule.condition;

    switch (type) {
      case 'contains':
        return this.checkContains(report, rule, includeTerms || []);

      case 'excludes':
        return this.checkExcludes(report, rule, excludeTerms || []);

      case 'contradiction':
        return this.checkContradiction(report, rule, targetFields);

      default:
        return null;
    }
  }

  /**
   * 检查「包含」规则：指定字段应包含某些词
   */
  private checkContains(
    report: PathologyReport,
    rule: ValidationRule,
    includeTerms: string[]
  ): ValidationResult | null {
    // 默认检查诊断结论字段
    const targetField = rule.condition.targetFields?.[0] || 'diagnosisConclusion';
    const fieldValue = this.getFieldValue(report, targetField);

    if (!fieldValue) return null;

    const missingTerms = includeTerms.filter(
      (term) => !fieldValue.includes(term)
    );

    if (missingTerms.length > 0) {
      return this.createResult(report, rule, 'warning', `字段「${targetField}」应包含但缺失: ${missingTerms.join(', ')}`);
    }

    return null;
  }

  /**
   * 检查「排除」规则：指定字段不应包含某些词
   * 例如：肉眼描述排除了某组织，但镜下描述或诊断结论中出现了该组织
   */
  private checkExcludes(
    report: PathologyReport,
    rule: ValidationRule,
    excludeTerms: string[]
  ): ValidationResult | null {
    // 获取肉眼描述中的排除词
    const grossDesc = report.grossDescription || '';
    const microscopicDesc = report.microscopicDescription || '';
    const diagnosis = report.diagnosisConclusion || '';

    // 找出在肉眼描述中被排除但在镜下/诊断中出现的词
    const foundViolations: { term: string; field: string }[] = [];

    for (const term of excludeTerms) {
      // 检查镜下描述是否包含该词（而肉眼描述可能排除了它）
      if (microscopicDesc.includes(term) && !grossDesc.includes(term)) {
        foundViolations.push({ term, field: 'microscopicDescription' });
      }
      // 检查诊断结论是否包含该词
      if (diagnosis.includes(term) && !grossDesc.includes(term)) {
        foundViolations.push({ term, field: 'diagnosisConclusion' });
      }
    }

    if (foundViolations.length > 0) {
      const details = foundViolations
        .map((v) => `「${v.term}」出现在${v.field === 'microscopicDescription' ? '镜下描述' : '诊断结论'}，但未在肉眼描述中提及`)
        .join('；');

      return this.createResult(report, rule, rule.severity, details, {
        microscopicDescription: microscopicDesc,
        diagnosisConclusion: diagnosis,
        grossDescription: grossDesc,
      });
    }

    return null;
  }

  /**
   * 检查「矛盾」规则：两个字段之间的逻辑矛盾
   * 例如：肉眼描述和镜下描述的部位不一致
   */
  private checkContradiction(
    report: PathologyReport,
    rule: ValidationRule,
    targetFields?: string[]
  ): ValidationResult | null {
    // 检查是否有矛盾词对（contradictionPairs）- 肿瘤专科规则专用
    if (rule.condition.contradictionPairs && rule.condition.contradictionPairs.length > 0) {
      return this.checkOncologyContradiction(report, rule, rule.condition.contradictionPairs);
    }

    // 检查是否有N分期词项（N staging）- 肿瘤专科规则专用
    if (rule.condition.nStagingTerms) {
      return this.checkNStagingContradiction(report, rule, rule.condition.nStagingTerms);
    }

    // 标准矛盾检测逻辑
    if (!targetFields || targetFields.length < 2) return null;

    const [field1, field2] = targetFields;
    const value1 = this.getFieldValue(report, field1) || '';
    const value2 = this.getFieldValue(report, field2) || '';

    // 矛盾检测：两个字段都存在但内容相互排斥
    // 这需要更复杂的语义分析，这里简化处理
    if (!value1 || !value2) return null;

    // 检查是否存在明显的矛盾指示词
    const contradictionIndicators = [
      { positive: '未见', negative: '可见' },
      { positive: '无', negative: '有' },
      { positive: '阴性', negative: '阳性' },
      { positive: '良性', negative: '恶性' },
    ];

    for (const indicator of contradictionIndicators) {
      const hasPositive1 = value1.includes(indicator.positive);
      const hasNegative1 = value1.includes(indicator.negative);
      const hasPositive2 = value2.includes(indicator.positive);
      const hasNegative2 = value2.includes(indicator.negative);

      // 如果第一个字段说"未见"，第二个字段说"可见"，则是矛盾
      if (hasPositive1 && hasNegative2) {
        return this.createResult(
          report,
          rule,
          rule.severity,
          `字段「${field1}」与「${field2}」存在逻辑矛盾：${value1} vs ${value2}`
        );
      }

      if (hasNegative1 && hasPositive2) {
        return this.createResult(
          report,
          rule,
          rule.severity,
          `字段「${field1}」与「${field2}」存在逻辑矛盾：${value1} vs ${value2}`
        );
      }
    }

    return null;
  }

  /**
   * 检查肿瘤专科矛盾规则（contradictionPairs）
   * 例如：根治性切除 vs 切缘阳性
   */
  private checkOncologyContradiction(
    report: PathologyReport,
    rule: ValidationRule,
    pairs: Array<{ term1: string; term2: string; field: string }>
  ): ValidationResult | null {
    for (const pair of pairs) {
      const fieldValue = this.getFieldValue(report, pair.field) || '';

      const hasTerm1 = fieldValue.includes(pair.term1);
      const hasTerm2 = fieldValue.includes(pair.term2);

      // 如果同时包含两个矛盾词，则触发规则
      if (hasTerm1 && hasTerm2) {
        return this.createResult(
          report,
          rule,
          rule.severity,
          `诊断结论中同时出现「${pair.term1}」与「${pair.term2}」，存在逻辑矛盾`
        );
      }
    }

    return null;
  }

  /**
   * 检查淋巴结数目与N分期矛盾
   * 例如：报告"淋巴结未见转移(0/13)"应为N0，若诊断为N1/N2则存在矛盾
   */
  private checkNStagingContradiction(
    report: PathologyReport,
    rule: ValidationRule,
    nStagingTerms: Record<string, string[]>
  ): ValidationResult | null {
    const diagnosis = report.diagnosisConclusion || '';

    // 提取淋巴结转移信息，例如从"淋巴结转移(3/22)"提取3和22
    const lymphNodeMatch = diagnosis.match(/淋巴结.*?\((\d+)\/(\d+)\)/);
    if (!lymphNodeMatch) return null;

    const positiveCount = parseInt(lymphNodeMatch[1], 10);
    const totalCount = parseInt(lymphNodeMatch[2], 10);

    // 从nStagingTerms中查找匹配的N分期
    for (const [nStage, indicators] of Object.entries(nStagingTerms)) {
      // 检查诊断中是否提到了这个N分期
      const hasNStage = indicators.some(indicator => diagnosis.includes(indicator) || diagnosis.includes(nStage));

      if (hasNStage) {
        // 根据阳性淋巴结数量判断应该是哪个N分期
        let expectedNStage = 'N0';
        if (positiveCount === 0) {
          expectedNStage = 'N0';
        } else if (positiveCount <= 2) {
          expectedNStage = 'N1';
        } else if (positiveCount <= 9) {
          expectedNStage = 'N2';
        } else {
          expectedNStage = 'N3';
        }

        // 如果提到的N分期与预期不符，则为矛盾
        if (nStage !== expectedNStage && diagnosis.includes(nStage)) {
          return this.createResult(
            report,
            rule,
            rule.severity,
            `淋巴结清扫${totalCount}枚，转移${positiveCount}枚（${positiveCount}/${totalCount}），病理应为${expectedNStage}，但诊断结论提及${nStage}，存在分期矛盾`
          );
        }
      }
    }

    return null;
  }

  /**
   * 获取报告指定字段的值
   */
  private getFieldValue(report: PathologyReport, fieldName: string): string {
    switch (fieldName) {
      case 'grossDescription':
        return report.grossDescription;
      case 'microscopicDescription':
        return report.microscopicDescription;
      case 'diagnosisConclusion':
        return report.diagnosisConclusion;
      case 'specimenType':
        return report.specimenType;
      case 'reportingPathologist':
        return report.reportingPathologist;
      default:
        return report.extra?.[fieldName] || '';
    }
  }

  /**
   * 创建验证结果
   */
  private createResult(
    report: PathologyReport,
    rule: ValidationRule,
    severity: Severity,
    details: string,
    suspiciousFields?: Record<string, string>
  ): ValidationResult {
    return {
      ruleId: rule.ruleId,
      reportId: report.id,
      patientId: report.patientId,
      severity,
      details,
      suspiciousFields,
    };
  }

  /**
   * 按严重度统计验证结果
   */
  static summarizeBySeverity(results: ValidationResult[]): Record<Severity, number> {
    return {
      critical: results.filter((r) => r.severity === 'critical').length,
      warning: results.filter((r) => r.severity === 'warning').length,
      info: results.filter((r) => r.severity === 'info').length,
    };
  }

  /**
   * 按规则ID统计验证结果
   */
  static summarizeByRule(results: ValidationResult[]): Record<string, number> {
    const summary: Record<string, number> = {};
    for (const result of results) {
      summary[result.ruleId] = (summary[result.ruleId] || 0) + 1;
    }
    return summary;
  }
}

export default RuleEngine;