/**
 * 病理报告质检系统 CLI 入口
 * 使用 commander.js 实现命令行接口
 *
 * 支持命令：
 * - validate: 批量验证病理报告
 * - list: 列出所有可用规则
 * - check: 快速检查单个报告
 */

import { Command, Option } from 'commander';
import { resolve } from 'path';
import { mkdirSync } from 'fs';
import { loadReports, loadReportsWithMapping } from '../loaders/index.js';
import { RuleEngine } from '../engine/index.js';
import { builtInRules } from '../rules/built-in-rules.js';
import { generateAndSaveReport } from '../reports/html-reporter.js';
import { generateAndSaveCsv } from '../reports/csv-reporter.js';
import { logger, initLoggerFromVerbose } from '../utils/index.js';
import { FieldMapper } from '../config/field-mapper.js';

// 版本号
const VERSION = '1.0.0';

// 创建 CLI 程序
const program = new Command();

program
  .name('pathology-qc')
  .description('病理报告AI辅助质检系统 - 对病理报告进行一致性规则校验')
  .version(VERSION);

/**
 * validate 命令：批量验证病理报告
 *
 * 参数：
 * --input: 输入数据文件路径（CSV/Excel/JSON）
 * --rules: 自定义规则文件路径（可选）
 * --mapping: 字段映射配置文件路径（可选）
 * --output: 输出目录路径
 * --format: 输出格式（html/csv/both）
 */
program
  .command('validate')
  .description('批量验证病理报告，生成 HTML 报告和 CSV 可疑清单')
  .addOption(new Option('-i, --input <path>', '输入数据文件路径（CSV/Excel/JSON）').makeOptionMandatory())
  .addOption(new Option('-r, --rules <path>', '自定义规则文件路径（可选）'))
  .addOption(new Option('-m, --mapping <path>', '字段映射配置文件路径（可选）'))
  .addOption(new Option('-o, --output <path>', '输出目录路径').default('./output'))
  .addOption(new Option('-f, --format <type>', '输出格式').default('both'))
  .addOption(new Option('--lang <lang>', '报告语言 (zh/en)').default('zh'))
  .addOption(new Option('--verbose', '显示详细日志'))
  .action(async (options) => {
    const verbose = options.verbose || false;
    initLoggerFromVerbose(verbose);
    const log = logger;

    const inputPath = resolve(process.cwd(), options.input);
    const outputPath = resolve(process.cwd(), options.output);

    log.debug('开始批量验证...');
    log.debug(`输入文件: ${inputPath}`);
    log.debug(`输出目录: ${outputPath}`);
    log.debug(`输出格式: ${options.format}`);

    // 加载字段映射配置（如果指定）
    let fieldMapper: FieldMapper | undefined;
    if (options.mapping) {
      const mappingPath = resolve(process.cwd(), options.mapping);
      try {
        fieldMapper = FieldMapper.loadFromFile(mappingPath);
        log.info(`已加载字段映射配置: ${options.mapping}`);
      } catch (err: unknown) {
        log.error(`加载字段映射配置失败: ${err}`);
        process.exit(1);
      }
    }

    try {
      // 1. 加载报告数据
      log.info('正在加载报告数据...');
      const loaderResult = fieldMapper
        ? await loadReportsWithMapping(inputPath, fieldMapper)
        : await loadReports(inputPath);

      if (loaderResult.errors.length > 0) {
        log.warn(`加载过程中有 ${loaderResult.errors.length} 条错误`);
        loaderResult.errors.slice(0, 5).forEach((err) => {
          log.warn(`  行 ${err.row}: ${err.message}`);
        });
        if (loaderResult.errors.length > 5) {
          log.warn(`  ... 还有 ${loaderResult.errors.length - 5} 条错误`);
        }
      }

      if (loaderResult.reports.length === 0) {
        log.error('没有找到有效的病理报告数据');
        process.exit(1);
      }

      log.info(`成功加载 ${loaderResult.reports.length} 份病理报告`);

      // 2. 初始化规则引擎并加载规则
      log.info('正在加载规则...');
      const engine = new RuleEngine();

      // 加载内置规则
      await engine.loadBuiltInRules();

      // 加载自定义规则（如果有）
      if (options.rules) {
        const rulesPath = resolve(process.cwd(), options.rules);
        try {
          await engine.loadAndMergeCustomRules(rulesPath);
          log.info(`已加载自定义规则文件: ${options.rules}`);
        } catch (err: unknown) {
          log.error(`加载自定义规则失败: ${err}`);
          process.exit(1);
        }
      }

      log.debug(`当前规则数量: ${engine.getRuleCount()}`);

      // 3. 执行验证
      log.info('正在执行规则检测...');
      const results = engine.validate(loaderResult.reports);

      // 4. 输出统计摘要
      const summary = RuleEngine.summarizeBySeverity(results);
      const total = loaderResult.reports.length;
      const suspiciousCount = results.length;
      const passRate = ((total - suspiciousCount) / total * 100).toFixed(1);

      console.log('\n========== 验证结果摘要 ==========');
      console.log(`总报告数:     ${total}`);
      console.log(`可疑报告数:   ${suspiciousCount}`);
      console.log(`通过率:       ${passRate}%`);
      console.log(`  - 关键矛盾 (critical): ${summary.critical}`);
      console.log(`  - 警告 (warning):       ${summary.warning}`);
      console.log(`  - 提示 (info):           ${summary.info}`);
      console.log('===================================\n');

      // 5. 生成输出文件
      log.info(`输出格式: ${options.format}`);

      // 确保输出目录存在
      mkdirSync(outputPath, { recursive: true });

      if (options.format === 'both' || options.format === 'html') {
        try {
          const htmlPath = await generateAndSaveReport(
            loaderResult.reports,
            results,
            { outputPath, fileName: 'report.html', lang: options.lang }
          );
          log.info(`✅ HTML 报告已生成: ${htmlPath}`);
        } catch (err: unknown) {
          log.error(`HTML 报告生成失败: ${err}`);
        }
      }

      if (options.format === 'both' || options.format === 'csv') {
        try {
          const csvPath = await generateAndSaveCsv(
            results,
            loaderResult.reports,
            { outputPath, fileName: 'suspicious-list.csv' }
          );
          log.info(`✅ CSV 可疑清单已生成: ${csvPath}`);
        } catch (err: unknown) {
          log.error(`CSV 可疑清单生成失败: ${err}`);
        }
      }

      // 6. 按规则ID统计
      if (results.length > 0) {
        const byRule = RuleEngine.summarizeByRule(results);
        console.log('\n各规则触发统计:');
        for (const [ruleId, count] of Object.entries(byRule)) {
          console.log(`  ${ruleId}: ${count} 次`);
        }
      }

      log.info('批量验证完成');

    } catch (error) {
      log.error('验证过程出错:', error);
      process.exit(1);
    }
  });

/**
 * list 命令：列出所有可用规则
 */
program
  .command('list')
  .description('列出所有可用的内置规则（可指定自定义规则文件）')
  .option('--json', '以 JSON 格式输出')
  .option('-r, --rules <path>', '自定义规则文件路径（与内置规则合并）')
  .option('--verbose', '显示详细日志')
  .action(async (options) => {
    initLoggerFromVerbose(options.verbose || false);
    const log = logger;

    const engine = new RuleEngine();
    await engine.loadBuiltInRules();

    const builtInCount = engine.getRuleCount();
    let rules = engine.getRules();
    let customRuleCount = 0;

    // 加载自定义规则（如果有）
    if (options.rules) {
      const rulesPath = resolve(process.cwd(), options.rules);
      try {
        await engine.loadAndMergeCustomRules(rulesPath);
        rules = engine.getRules();
        customRuleCount = rules.length - builtInCount;
        log.info(`已加载自定义规则文件: ${options.rules}`);
      } catch (err: unknown) {
        log.error(`加载自定义规则失败: ${err}`);
        process.exit(1);
      }
    }

    const summary = {
      total: rules.length,
      critical: rules.filter(r => r.severity === 'critical').length,
      warning: rules.filter(r => r.severity === 'warning').length,
      info: rules.filter(r => r.severity === 'info').length,
    };

    if (options.json) {
      // JSON 格式输出
      console.log(JSON.stringify({
        rules,
        summary,
        customRuleCount
      }, null, 2));
    } else {
      // 人类可读格式
      const ruleSource = customRuleCount > 0 ? '（内置 + 自定义）' : '（内置）';
      console.log(`\n========== 规则列表 ${ruleSource} ==========\n`);
      console.log(`共 ${summary.total} 条规则 (critical: ${summary.critical}, warning: ${summary.warning}, info: ${summary.info})`);
      if (customRuleCount > 0) {
        console.log(`  其中自定义规则: ${customRuleCount} 条`);
      }
      console.log();

      for (const rule of rules) {
        const severityIcon = {
          critical: '🔴',
          warning: '🟡',
          info: '🔵'
        }[rule.severity];

        console.log(`${severityIcon} [${rule.ruleId}] ${rule.name}`);
        console.log(`    描述: ${rule.description}`);
        console.log(`    类型: ${rule.type} | 严重度: ${rule.severity} | 状态: ${rule.enabled ? '启用' : '禁用'}`);
        console.log();
      }

      console.log('===================================\n');
    }
  });

/**
 * check 命令：快速检查单个报告
 *
 * 参数：
 * <reportId>: 报告ID
 * --input: 输入数据文件路径
 */
program
  .command('check <reportId>')
  .description('快速检查单个报告的质检结果')
  .addOption(new Option('-i, --input <path>', '输入数据文件路径（CSV/Excel/JSON）').makeOptionMandatory())
  .addOption(new Option('--verbose', '显示详细日志'))
  .action(async (reportId, options) => {
    const verbose = options.verbose || false;
    initLoggerFromVerbose(verbose);
    const log = logger;

    const inputPath = resolve(process.cwd(), options.input);

    log.debug(`正在检查报告: ${reportId}`);
    log.debug(`输入文件: ${inputPath}`);

    try {
      // 1. 加载报告数据
      log.info('正在加载报告数据...');
      const loaderResult = await loadReports(inputPath);

      if (loaderResult.errors.length > 0) {
        log.warn(`加载过程中有 ${loaderResult.errors.length} 条错误`);
      }

      // 2. 查找指定报告
      const report = loaderResult.reports.find(r => r.id === reportId);

      if (!report) {
        log.error(`未找到报告: ${reportId}`);
        console.log(`共有 ${loaderResult.reports.length} 份报告`);
        console.log('报告ID列表:');
        loaderResult.reports.slice(0, 10).forEach(r => {
          console.log(`  - ${r.id} (患者: ${r.patientId})`);
        });
        if (loaderResult.reports.length > 10) {
          console.log(`  ... 还有 ${loaderResult.reports.length - 10} 份报告`);
        }
        process.exit(1);
      }

      log.info(`找到报告: ${report.id}`);
      console.log(`  患者ID: ${report.patientId}`);
      console.log(`  报告日期: ${report.reportDate}`);
      console.log(`  标本类型: ${report.specimenType}`);
      console.log(`  报告医师: ${report.reportingPathologist}`);

      // 3. 初始化规则引擎
      log.info('正在加载规则...');
      const engine = new RuleEngine();
      await engine.loadBuiltInRules();

      // 4. 执行验证
      log.info('正在执行规则检测...');
      const results = engine.validate([report]);

      // 5. 输出结果
      if (results.length === 0) {
        console.log('\n✅ 该报告未发现一致性矛盾');
        process.exit(0);
      } else {
        console.log(`\n⚠️  该报告发现 ${results.length} 条可疑矛盾:\n`);

        for (const result of results) {
          const severityIcon = {
            critical: '🔴',
            warning: '🟡',
            info: '🔵'
          }[result.severity];

          const rule = builtInRules.find(r => r.ruleId === result.ruleId);
          const ruleName = rule?.name || result.ruleId;

          console.log(`${severityIcon} [${result.ruleId}] ${ruleName}`);
          console.log(`    严重度: ${result.severity}`);
          console.log(`    详情: ${result.details}`);
          if (result.suspiciousFields) {
            console.log('    可疑字段:');
            for (const [field, content] of Object.entries(result.suspiciousFields)) {
              if (content) {
                console.log(`      - ${field}: ${content.substring(0, 100)}${content.length > 100 ? '...' : ''}`);
              }
            }
          }
          console.log();
        }

        process.exit(1);
      }

    } catch (error) {
      log.error('检查过程出错:', error);
      process.exit(1);
    }
  });

/**
 * test 命令：批量规则测试
 *
 * 参数：
 * --rules: 规则文件路径
 * --input: 输入数据文件路径（CSV/Excel/JSON）
 */
program
  .command('test')
  .description('批量测试规则效果，输出各规则的触发率和检测效果统计')
  .addOption(new Option('-r, --rules <path>', '规则文件路径（JSON）').makeOptionMandatory())
  .addOption(new Option('-i, --input <path>', '输入数据文件路径（CSV/Excel/JSON）').makeOptionMandatory())
  .addOption(new Option('--verbose', '显示详细日志'))
  .action(async (options) => {
    const verbose = options.verbose || false;
    initLoggerFromVerbose(verbose);
    const log = logger;

    const rulesPath = resolve(process.cwd(), options.rules);
    const inputPath = resolve(process.cwd(), options.input);

    log.debug('开始批量规则测试...');
    log.debug(`规则文件: ${rulesPath}`);
    log.debug(`输入文件: ${inputPath}`);

    try {
      // 1. 加载规则文件
      log.info('正在加载规则...');
      const engine = new RuleEngine();
      await engine.loadRules(rulesPath);
      const allRules = engine.getRules();

      if (allRules.length === 0) {
        log.error('未找到任何有效规则');
        process.exit(1);
      }

      log.info(`成功加载 ${allRules.length} 条规则`);

      // 2. 加载报告数据
      log.info('正在加载报告数据...');
      const loaderResult = await loadReports(inputPath);

      if (loaderResult.errors.length > 0) {
        log.warn(`加载过程中有 ${loaderResult.errors.length} 条错误`);
      }

      if (loaderResult.reports.length === 0) {
        log.error('没有找到有效的病理报告数据');
        process.exit(1);
      }

      log.info(`成功加载 ${loaderResult.reports.length} 份病理报告`);

      // 3. 对每条规则单独测试并统计
      log.info('正在执行规则检测...');

      interface RuleTestResult {
        ruleId: string;
        ruleName: string;
        severity: string;
        totalTriggers: number;
        critical: number;
        warning: number;
        info: number;
        triggerRate: string;
      }

      const ruleTestResults: RuleTestResult[] = [];
      let zeroTriggerRules: string[] = [];

      for (const rule of allRules) {
        // 创建临时引擎，仅包含当前规则进行独立测试
        const testEngine = new RuleEngine();
        testEngine.setRules([rule]);
        const singleRuleResults = testEngine.validate(loaderResult.reports);

        const bySeverity = {
          critical: singleRuleResults.filter(r => r.severity === 'critical').length,
          warning: singleRuleResults.filter(r => r.severity === 'warning').length,
          info: singleRuleResults.filter(r => r.severity === 'info').length,
        };

        const totalTriggers = singleRuleResults.length;
        const triggerRate = loaderResult.reports.length > 0
          ? ((totalTriggers / loaderResult.reports.length) * 100).toFixed(1)
          : '0.0';

        ruleTestResults.push({
          ruleId: rule.ruleId,
          ruleName: rule.name,
          severity: rule.severity,
          totalTriggers,
          critical: bySeverity.critical,
          warning: bySeverity.warning,
          info: bySeverity.info,
          triggerRate: `${triggerRate}%`,
        });

        if (totalTriggers === 0) {
          zeroTriggerRules.push(`${rule.ruleId} (${rule.name})`);
        }
      }

      // 4. 输出统计表格
      console.log('\n========== 规则测试结果 ==========\n');
      console.log(`测试数据: ${loaderResult.reports.length} 份报告`);
      console.log(`规则数量: ${allRules.length} 条\n`);

      // 表头
      console.log(
        '规则ID   规则名称                     严重度   触发次数   关键   警告   提示   触发率'
      );
      console.log(
        '----------------------------------------------------------------------------------------'
      );

      for (const result of ruleTestResults) {
        const ruleNamePadded = result.ruleName.padEnd(24).substring(0, 24);
        const parts = [
          result.ruleId.padEnd(8),
          ruleNamePadded,
          result.severity.padEnd(9),
          String(result.totalTriggers).padStart(8),
          String(result.critical).padStart(4),
          String(result.warning).padStart(4),
          String(result.info).padStart(4),
          result.triggerRate
        ];
        console.log(parts.join('   '));
      }

      console.log(
        '----------------------------------------------------------------------------------------'
      );

      // 汇总行
      const totalTriggersAll = ruleTestResults.reduce((sum, r) => sum + r.totalTriggers, 0);
      const totalCritical = ruleTestResults.reduce((sum, r) => sum + r.critical, 0);
      const totalWarning = ruleTestResults.reduce((sum, r) => sum + r.warning, 0);
      const totalInfo = ruleTestResults.reduce((sum, r) => sum + r.info, 0);

      const summaryParts = [
        '汇总'.padEnd(8) + '(全部规则)'.padEnd(24),
        String(totalTriggersAll).padStart(8),
        String(totalCritical).padStart(4),
        String(totalWarning).padStart(4),
        String(totalInfo).padStart(4)
      ];
      console.log(summaryParts.join('   '));

      console.log('\n===================================\n');

      // 5. 零触发规则警告
      if (zeroTriggerRules.length > 0) {
        log.warn('以下规则未触发任何报告（可能规则配置有误或数据不匹配）:');
        for (const ruleDesc of zeroTriggerRules) {
          log.warn(`  [!] ${ruleDesc}`);
        }
        console.log();
      }

      // 6. 输出 JSON 格式（供其他工具使用）
      if (verbose) {
        const jsonOutput = {
          summary: {
            totalReports: loaderResult.reports.length,
            totalRules: allRules.length,
            totalTriggers: totalTriggersAll,
            zeroTriggerRuleCount: zeroTriggerRules.length,
          },
          ruleResults: ruleTestResults,
          zeroTriggerRules,
        };
        log.debug('JSON 格式输出:');
        console.log(JSON.stringify(jsonOutput, null, 2));
      }

      log.info('批量规则测试完成');

    } catch (error) {
      log.error('测试过程出错:', error);
      process.exit(1);
    }
  });

// 解析命令行参数
program.parse(process.argv);

// 如果没有任何命令，显示帮助
if (process.argv.length === 2) {
  program.help();
}