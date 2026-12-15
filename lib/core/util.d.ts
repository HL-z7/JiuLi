declare class Util {
    /** 最近发言过的 user_id → 昵称缓存（徽章日志里用于 @ 显示名字） */
    userNameCache: Map<string, string>;
    /** 缩短超长 ID（如官机 appId♦openid），普通 QQ/群号保持原样 */
    shortId(id: any): string;
    /** 截断文本（日志预览用） */
    truncate(str: any, length?: number): string;
    /** 记录 user_id → 昵称（上限 2000 条） */
    rememberUserName(userId: any, name: any): void;
    /** 查找用户显示名：优先消息段自带，其次群成员/好友缓存，最后最近发言缓存 */
    resolveUserName(qq: any, e?: any): string;
    /** 格式化单个 at 消息段（徽章日志用） */
    formatAt(item: any, e?: any): string;
    /** 提取消息中的所有 @ 列表（用于徽章日志前缀展示） */
    extractAts(e: any): string[];
    /** 提取消息中的附件标签（用于文字+图片/语音/文件混排时的日志预览） */
    extractMediaTags(e: any): string[];
    /** 判断消息是否包含引用回复 */
    hasReply(e: any): boolean;
    /** 描述消息内容（日志用），输出如 `"你好" + @10001 + 图片(11.5KB)` */
    describeMsg(msg: any, e?: any): string;
    /** 徽章风格的 describeMsg：@ 解析昵称、图片显示 MB、空文本段跳过 */
    describeMsgBadge(msg: any, e?: any): string;
    /** 事件场景描述（日志用），如 `群 测试群(888777666) · 测试用户(10001) · 主人` */
    describeScene(e: any, colored?: boolean): string;
    /** 徽章风格的场景描述：缩略长 ID、标签方括号、收紧分隔符 */
    describeSceneBadge(e: any, colored?: boolean): string;
    /** 耗时着色：<300ms 绿、<1s 黄、再慢红 */
    colorCost(ms: number, colored?: boolean): string;
    /** 日志中标记的消息来源（分发时写入，回复时读取） */
    markPlugin(e: any, name: string, key: string): void;
    makeLogID(id: any): any;
    isLogLevelEnabled(level: string): any;
    makeLog(level: string, msg: any, id?: any, force?: boolean): void;
    makeError(msg: string, ...obj: any[]): any;
    /**
     * 堆栈里第一处「业务代码」位置：优先 plugins/ 下的帧，找不到就退回第一处非内核帧
     * （node: 内部 / node_modules / lib/core 都不算），用于把报错落到具体文件行
     */
    errorFrame(error: any, keyword?: string): string;
    /** 统一的插件报错格式：一行原因 + 插件内出错位置 + 可选提示（完整堆栈由调用方按 debug 输出） */
    describeError(error: any, title: string, hint?: string): string;
    fsStat(file: string, opts?: any): Promise<false | import("fs").Stats>;
    mkdir(dir: string, opts?: any): Promise<boolean>;
    rm(file: string, opts?: any): Promise<boolean>;
    glob(pattern: string, opts?: any): Promise<string[]>;
    download(url: string, file?: string, opts?: any): Promise<{
        url: string;
        file: string | undefined;
        buffer: any;
    }>;
    /** 带磁盘持久化的 Map（插件数据存储） */
    makeMap(parent_map: any, parent_key: string, map: Map<any, any>): Map<any, any>;
    setMap(map: any, set: any, key: string, value: any): Promise<any>;
    delMap(map: any, del: any, key: string): Promise<boolean>;
    importMap(dir: string, map: Map<any, any>): Promise<Map<any, any>>;
    getMap(dir: string): Promise<any>;
    StringOrNull(data: any): string;
    StringOrBuffer(data: any, base64?: boolean): any;
    getCircularReplacer(): (this: any, _key: string, value: any) => any;
    String(data: any, opts?: any): any;
    Loging(data: any, opts?: any): any;
    /** 统一取 Buffer / base64:// / http(s) / file:// / 本地路径 */
    Buffer(data: any, opts?: any): Promise<any>;
    fileType(data: any, opts?: any): Promise<any>;
    /**
     * 重启 / 停止命令会被 pm2 的 TreeKill 连带收掉：子进程以 SIGINT 结束，
     * 但 pm2 守护进程早已收到指令，属于预期结果，不能当失败报。
     */
    isExpectedSignal(error: any, opts?: any): boolean;
    exec(cmd: string | string[], opts?: any): Promise<any>;
    cmdPath(cmd: string, opts?: any): Promise<any>;
    cmdStart(cmd: string, args?: string[], opts?: any): import("child_process").ChildProcessWithoutNullStreams;
    /** 在同一终端内启动进程（重启用，不开新窗口） */
    cmdInherit(cmd: string, args?: string[], opts?: any): import("child_process").ChildProcessWithoutNullStreams;
    getTimeDiff(time1?: number, time2?: number): string;
    promiseEvent(event: any, resolve: string, reject?: string, timeout?: number): any;
    sleepTimeout: symbol;
    sleep(time?: number, promise?: Promise<any>): any;
    debounceTime: symbol;
    debounce(func: (...args: any[]) => any, time?: number): (this: any, ...args: any[]) => any;
}
declare const _default: Util;
export default _default;
