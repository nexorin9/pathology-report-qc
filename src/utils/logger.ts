/**
 * 统一日志模块
 * 支持 error/warn/info/debug 四级日志
 * 日志输出到 logs/ 目录和控制台
 */

import { appendFileSync, existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';

// 日志级别枚举
export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

// 日志级别名称
const LOG_LEVEL_NAMES: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: 'DEBUG',
  [LogLevel.INFO]: 'INFO',
  [LogLevel.WARN]: 'WARN',
  [LogLevel.ERROR]: 'ERROR',
};

// 日志级别颜色（ANSI 转义码，用于控制台着色）
const LOG_COLORS: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: '\x1b[36m',   // 青色
  [LogLevel.INFO]: '\x1b[32m',    // 绿色
  [LogLevel.WARN]: '\x1b[33m',    // 黄色
  [LogLevel.ERROR]: '\x1b[31m',   // 红色
};

const RESET_COLOR = '\x1b[0m';

// 日志配置接口
export interface LoggerConfig {
  level: LogLevel;
  logDir: string;
  logFileName: string;
  enableConsole: boolean;
  enableFile: boolean;
}

// 默认配置
const DEFAULT_CONFIG: LoggerConfig = {
  level: LogLevel.INFO,
  logDir: './logs',
  logFileName: 'pathology-qc.log',
  enableConsole: true,
  enableFile: true,
};

export class Logger {
  private config: LoggerConfig;
  private logFilePath: string | null = null;

  constructor(config: Partial<LoggerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.ensureLogDir();
  }

  /**
   * 确保日志目录存在
   */
  private ensureLogDir(): void {
    if (this.config.enableFile) {
      const logDir = this.config.logDir.startsWith('/')
        ? this.config.logDir
        : resolve(process.cwd(), this.config.logDir);

      if (!existsSync(logDir)) {
        mkdirSync(logDir, { recursive: true });
      }
      this.logFilePath = resolve(logDir, this.config.logFileName);
    }
  }

  /**
   * 设置日志级别
   */
  public setLevel(level: LogLevel): void {
    this.config.level = level;
  }

  /**
   * 获取日志级别
   */
  public getLevel(): LogLevel {
    return this.config.level;
  }

  /**
   * 检查是否启用 debug 模式
   */
  public isDebugEnabled(): boolean {
    return this.config.level <= LogLevel.DEBUG;
  }

  /**
   * 格式化日志消息
   */
  private formatMessage(level: LogLevel, message: string, ...args: unknown[]): string {
    const timestamp = new Date().toISOString();
    const formattedArgs = args.length > 0
      ? ' ' + args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ')
      : '';
    return `[${timestamp}] [${LOG_LEVEL_NAMES[level]}] ${message}${formattedArgs}`;
  }

  /**
   * 写入日志到文件
   */
  private writeToFile(formattedMessage: string): void {
    if (this.config.enableFile && this.logFilePath) {
      try {
        appendFileSync(this.logFilePath, formattedMessage + '\n', 'utf-8');
      } catch (err) {
        // 静默处理文件写入错误，避免日志系统本身报错
        console.error(`[Logger] Failed to write to log file: ${err}`);
      }
    }
  }

  /**
   * 输出到控制台（带颜色）
   */
  private writeToConsole(level: LogLevel, formattedMessage: string): void {
    if (this.config.enableConsole) {
      const color = LOG_COLORS[level];
      console.log(`${color}${formattedMessage}${RESET_COLOR}`);
    }
  }

  /**
   * 记录 debug 级别日志
   */
  public debug(message: string, ...args: unknown[]): void {
    if (this.config.level > LogLevel.DEBUG) return;

    const formattedMessage = this.formatMessage(LogLevel.DEBUG, message, ...args);
    this.writeToConsole(LogLevel.DEBUG, formattedMessage);
    this.writeToFile(formattedMessage);
  }

  /**
   * 记录 info 级别日志
   */
  public info(message: string, ...args: unknown[]): void {
    if (this.config.level > LogLevel.INFO) return;

    const formattedMessage = this.formatMessage(LogLevel.INFO, message, ...args);
    this.writeToConsole(LogLevel.INFO, formattedMessage);
    this.writeToFile(formattedMessage);
  }

  /**
   * 记录 warn 级别日志
   */
  public warn(message: string, ...args: unknown[]): void {
    if (this.config.level > LogLevel.WARN) return;

    const formattedMessage = this.formatMessage(LogLevel.WARN, message, ...args);
    this.writeToConsole(LogLevel.WARN, formattedMessage);
    this.writeToFile(formattedMessage);
  }

  /**
   * 记录 error 级别日志
   */
  public error(message: string, ...args: unknown[]): void {
    if (this.config.level > LogLevel.ERROR) return;

    const formattedMessage = this.formatMessage(LogLevel.ERROR, message, ...args);
    this.writeToConsole(LogLevel.ERROR, formattedMessage);
    this.writeToFile(formattedMessage);
  }

  /**
   * 获取日志文件路径
   */
  public getLogFilePath(): string | null {
    return this.logFilePath;
  }

  /**
   * 创建一个子记录器（带有前缀）
   */
  public child(_prefix: string): Logger {
    const childConfig = { ...this.config };
    return new Logger(childConfig);
  }
}

// 全局日志记录器实例
let globalLogger: Logger | null = null;

/**
 * 获取全局日志记录器
 */
export function getLogger(): Logger {
  if (!globalLogger) {
    globalLogger = new Logger();
  }
  return globalLogger;
}

/**
 * 初始化全局日志记录器
 */
export function initLogger(config?: Partial<LoggerConfig>): Logger {
  globalLogger = new Logger(config);
  return globalLogger;
}

/**
 * 从命令行 verbose 参数初始化日志级别
 */
export function initLoggerFromVerbose(verbose: boolean): Logger {
  const config: Partial<LoggerConfig> = {};
  if (verbose) {
    config.level = LogLevel.DEBUG;
  }
  return initLogger(config);
}

// 导出便捷方法
export const logger = {
  debug: (message: string, ...args: unknown[]) => getLogger().debug(message, ...args),
  info: (message: string, ...args: unknown[]) => getLogger().info(message, ...args),
  warn: (message: string, ...args: unknown[]) => getLogger().warn(message, ...args),
  error: (message: string, ...args: unknown[]) => getLogger().error(message, ...args),
};
