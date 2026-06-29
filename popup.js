document.addEventListener('DOMContentLoaded', () => {
    const asinInput = document.getElementById('asinInput');
    const statusText = document.getElementById('statusText');
    const platformInfo = document.getElementById('platformInfo');
    const batchSizeInput = document.getElementById('batchSize');
    const delayTimeInput = document.getElementById('delayTime');

    const saveBtn = document.getElementById('saveBtn');
    const fillBtn = document.getElementById('fillBtn');
    const startAutoBtn = document.getElementById('startAutoBtn');
    const stopAutoBtn = document.getElementById('stopAutoBtn');
    const clearBtn = document.getElementById('clearBtn');

    const PLATFORM_CONFIGS = {
        'h10_cerebro': { defaultBatch: 10, defaultDelay: 2, name: 'H10 ASIN' },
        'h10_magnet': { defaultBatch: 200, defaultDelay: 2, name: 'H10 关键词' },
        'sif': { defaultBatch: 50, defaultDelay: 2, name: 'Sif 拓词' },
        'unknown': { defaultBatch: 10, defaultDelay: 2, name: '未知平台' }
    };

    let currentPlatform = 'unknown';

    initCheck();

    function initCheck() {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            let detectedPlatform = 'unknown';
            
            // 1. 首先通过 URL 嗅探当前真实的平台
            if (tabs[0] && tabs[0].url) {
                let url = tabs[0].url.toLowerCase();
                if (url.includes('sif.com')) {
                    detectedPlatform = 'sif';
                } else if (url.includes('helium10.com')) {
                    if (url.includes('magnet.')) {
                        detectedPlatform = 'h10_magnet';
                    } else {
                        detectedPlatform = 'h10_cerebro';
                    }
                }
            }

            // 2. 然后再读取本地缓存
            chrome.storage.local.get(['savedPlatform'], (result) => {
                if (detectedPlatform !== 'unknown') {
                    // 只要当前处于支持的网页 (sif 或 h10)，永远以当前网页的 URL 为准！
                    currentPlatform = detectedPlatform;
                } else {
                    // 如果当前是在其他无关网页（比如百度），则尝试恢复上次保存的平台状态
                    if (result.savedPlatform && result.savedPlatform.startsWith('h10')) {
                        currentPlatform = result.savedPlatform;
                    } else if (result.savedPlatform === 'sif') {
                        currentPlatform = 'sif';
                    }
                }
                
                // 3. 最后统一更新一次 UI
                updatePanelUI();
            });
        });
        
        updateQueueText();
    }

    // ==========================================
    // 💡 核心新增：数据智能嗅探逻辑 (听取了你的建议)
    // ==========================================
    function detectH10Mode(text) {
        if (!text) return 'h10_cerebro';
        let items = text.split(/[\n,，\t]+/).map(s => s.trim()).filter(s => s.length > 0);
        if (items.length === 0) return 'h10_cerebro';

        // 取样前 5 项做多数表决，判断是 ASIN 还是关键词
        let sample = items.slice(0, Math.min(5, items.length));
        let asinCount = sample.filter(item => {
            let clean = item.trim().toUpperCase();
            // ASIN 判定：纯字母数字、长度恰好 10、且以 B0 开头（严格匹配）
            return /^B0[A-Z0-9]{8}$/.test(clean);
        }).length;

        // 如果样本中多数符合 ASIN 格式，则判定为 ASIN 模式
        return asinCount >= Math.ceil(sample.length / 2) ? 'h10_cerebro' : 'h10_magnet';
    }

    // 监听用户的粘贴/输入动作，实现秒切 UI
    asinInput.addEventListener('input', () => {
        let rawText = asinInput.value.trim();
        if (currentPlatform.startsWith('h10') && rawText.length > 0) {
            let detectedMode = detectH10Mode(rawText);
            if (currentPlatform !== detectedMode) {
                currentPlatform = detectedMode;
                updatePanelUI();
            }
        }
    });

    function updatePanelUI() {
        let cfg = PLATFORM_CONFIGS[currentPlatform];
        platformInfo.innerText = cfg.name;
        platformInfo.style.background = currentPlatform === 'unknown' ? '#6c757d' : '#28a745';
        batchSizeInput.value = cfg.defaultBatch;
        
        if (currentPlatform === 'h10_magnet') {
            asinInput.placeholder = "在此粘贴全部 关键词，用换行或逗号隔开...";
        } else if (currentPlatform === 'h10_cerebro') {
            asinInput.placeholder = "在此粘贴全部 ASIN，用空格、逗号或换行隔开...";
        }
        updateQueueText();
    }

    // ==========================================

    saveBtn.addEventListener('click', () => {
        let rawText = asinInput.value.trim();
        if (!rawText) return;

        // 点击保存时，再次强制智能判断一次
        if (currentPlatform.startsWith('h10')) {
            currentPlatform = detectH10Mode(rawText);
            updatePanelUI();
        }

        let uniqueData = [];

        if (currentPlatform === 'h10_magnet') {
            // --- 关键词清洗逻辑 (保留空格，不限制长度) ---
            let rawArray = rawText.split(/[\n,，\t]+/);
            let cleanedArray = rawArray
                .map(item => item.trim()) 
                .filter(item => item.length > 0); 
            uniqueData = [...new Set(cleanedArray)]; 
            
            let droppedCount = rawArray.length - uniqueData.length;
            if (droppedCount > 0) console.log(`🧹 工具提示: 已清理 ${droppedCount} 个重复关键词。`);
            
        } else {
            // --- ASIN 清洗逻辑 (严格清理幽灵字符并限制10位) ---
            let rawArray = rawText.split(/[\s,，\n]+/); 
            let cleanedArray = rawArray
                .map(item => item.trim().toUpperCase()) 
                .map(item => item.replace(/[^A-Z0-9]/g, '')) 
                .filter(item => item.length === 10); 

            uniqueData = [...new Set(cleanedArray)]; 
            let droppedCount = rawArray.length - uniqueData.length;
            if (droppedCount > 0) console.log(`🧹 工具提示: 已过滤 ${droppedCount} 个无效 ASIN。`);
        }

        chrome.storage.local.set({ asinQueue: uniqueData, savedPlatform: currentPlatform }, () => {
            asinInput.value = '';
            updateQueueText();
        });
    });

    clearBtn.addEventListener('click', () => {
        let textType = currentPlatform === 'h10_magnet' ? '关键词' : 'ASIN';
        if(confirm(`确定要清空尚未处理的 ${textType} 吗？`)) {
            chrome.storage.local.remove(['asinQueue', 'savedPlatform'], updateQueueText);
        }
    });

    function updateQueueText() {
        chrome.storage.local.get(['asinQueue'], (result) => {
            let queue = result.asinQueue || [];
            let textType = currentPlatform === 'h10_magnet' ? '关键词' : 'ASIN';
            statusText.innerText = `当前队列剩余: ${queue.length} 个 ${textType}`;
            let hasData = queue.length > 0;
            fillBtn.disabled = !hasData;
            startAutoBtn.disabled = !hasData;
        });
    }

    startAutoBtn.addEventListener('click', () => {
        let bSize = parseInt(batchSizeInput.value) || (currentPlatform === 'h10_magnet' ? 200 : 10);
        let dTime = parseInt(delayTimeInput.value) || 2; 

        chrome.storage.local.set({ batchSize: bSize, delayTime: dTime }, () => {
            startAutoBtn.style.display = 'none';
            stopAutoBtn.style.display = 'block';

            chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
                chrome.scripting.executeScript({
                    target: {tabId: tabs[0].id},
                    func: injectedAutomationBot,
                    args: ['START', currentPlatform]
                });
            });
        });
    });

    stopAutoBtn.addEventListener('click', () => {
        stopAutoBtn.style.display = 'none';
        startAutoBtn.style.display = 'block';
        chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
            chrome.scripting.executeScript({
                target: {tabId: tabs[0].id},
                func: injectedAutomationBot,
                args: ['STOP', currentPlatform]
            });
        });
    });

    fillBtn.addEventListener('click', () => {
        let bSize = parseInt(batchSizeInput.value) || (currentPlatform === 'h10_magnet' ? 200 : 10);
        chrome.storage.local.get(['asinQueue'], (result) => {
            let queue = result.asinQueue || [];
            if (queue.length === 0) return;
            let batch = queue.splice(0, bSize);
            chrome.storage.local.set({ asinQueue: queue }, () => {
                updateQueueText();
                chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
                    chrome.scripting.executeScript({
                        target: {tabId: tabs[0].id},
                        func: injectAsinsToPage, 
                        args: [batch.join(','), currentPlatform]
                    });
                });
            });
        });
    });
});

// =========================================================================
// 自动化执行引擎 (注入版)
// =========================================================================

async function injectedAutomationBot(command, platform) {
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    
    const waitForElement = async (selectorOrFn, timeoutMsg, maxWaitTime = 15000, interval = 500) => {
        let elapsedTime = 0;
        while (elapsedTime < maxWaitTime) {
            if (!window.__asin_auto_running) throw new Error("STOPPED_BY_USER"); 
            
            let el = typeof selectorOrFn === 'string' ? 
                     document.querySelector(selectorOrFn) : 
                     selectorOrFn();
                     
            if (el && el.offsetWidth > 0 && el.offsetHeight > 0) {
                return el;
            }
            
            await sleep(interval);
            elapsedTime += interval;
        }
        throw new Error(`超时: ${timeoutMsg}`);
    };

    const showLog = (msg, isError = false) => {
        let logDiv = document.getElementById('asin-auto-log');
        if (!logDiv) {
            logDiv = document.createElement('div');
            logDiv.id = 'asin-auto-log';
            logDiv.style.cssText = 'position:fixed; top:80px; right:20px; z-index:999999; background:rgba(0,0,0,0.85); color:#00ff00; padding:12px 20px; border-radius:6px; font-size:14px; font-family:monospace; pointer-events:none; box-shadow: 0 4px 6px rgba(0,0,0,0.3); transition: all 0.3s;';
            document.body.appendChild(logDiv);
        }
        logDiv.style.color = isError ? '#ff4d4d' : '#00ff00';
        logDiv.innerText = '🤖 ' + msg;
        console.log('分发助手: ', msg);
    };

    const simulateRealClick = (element) => {
        if (!element) return false;
        try {
            const mouseEventInit = { bubbles: true, cancelable: true, view: window };
            element.dispatchEvent(new MouseEvent('mousedown', mouseEventInit));
            element.dispatchEvent(new MouseEvent('mouseup', mouseEventInit));
            element.click(); 
            return true;
        } catch (e) {
            return false;
        }
    };

    if (command === 'STOP') {
        window.__asin_auto_running = false;
        showLog("🛑 任务已停止。", true);
        setTimeout(() => { document.getElementById('asin-auto-log')?.remove(); }, 3000);
        return;
    }

    if (command === 'START') {
        if (window.__asin_auto_running) return;
        window.__asin_auto_running = true;
        showLog("🚀 引擎启动...");
        
        while(window.__asin_auto_running) {
            try {
                let data = await new Promise(resolve => chrome.storage.local.get(['asinQueue', 'batchSize'], resolve));
                let queue = data.asinQueue || [];
                
                if (queue.length === 0) {
                    showLog("🎉 任务全部完成！");
                    alert("🎉 工具提示：队列处理完毕！");
                    window.__asin_auto_running = false;
                    break;
                }

                let bSize = data.batchSize || (platform === 'h10_magnet' ? 200 : 10);
                let batch = queue.slice(0, bSize);
                let isSuccess = false;

                // ============================================
                // 分支 1: H10 ASIN 模式
                // ============================================
                if (platform === 'h10_cerebro') {
                    showLog(`[H10 ASIN] 步骤1: 清理上一批数据...`);
                    
                    let clearSvg = document.querySelector('svg[data-icon="circle-xmark"]');
                    if (clearSvg) {
                        let clearBtn = clearSvg.closest('button');
                        if (clearBtn) simulateRealClick(clearBtn);
                    }
                    
                    document.querySelectorAll('svg[data-icon="xmark"]').forEach(svg => {
                        let btn = svg.closest('button');
                        if(btn) simulateRealClick(btn);
                    });

                    let inputElement = await waitForElement(
                        () => document.querySelector('input[placeholder*="10"]') || Array.from(document.querySelectorAll('input')).find(el => (el.placeholder || '').includes('10')),
                        "等待 ASIN 输入框出现", 
                        5000
                    );

                    showLog(`[H10 ASIN] 步骤2: 填入 ${batch.length} 个 ASIN...`);
                    inputElement.focus();

                    let pasteText = batch.join('\n');
                    let nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                    nativeInputValueSetter.call(inputElement, pasteText);
                    inputElement.dispatchEvent(new Event('input', { bubbles: true }));
                    await sleep(200);
                    let dt = new DataTransfer();
                    dt.setData('text/plain', pasteText);
                    inputElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                    
                    await sleep(1500); 
                    
                    let searchBtn = await waitForElement('button[data-testid="getkeywords"]', "等待获取关键词按钮", 5000);
                    showLog(`[H10 ASIN] 准备点击查询...`);
                    simulateRealClick(searchBtn);
                    
                    await sleep(3000);

                    try {
                        let newSearchBtn = await waitForElement(
                            () => Array.from(document.querySelectorAll('button')).find(el => {
                                let txt = (el.innerText || '').toLowerCase();
                                return txt.includes('运行新搜索') || txt.includes('run new search');
                            }), 
                            "等待拦截弹窗", 
                            3000 
                        );
                        simulateRealClick(newSearchBtn);
                        showLog(`ℹ️ 已绕过历史搜索记录弹窗`);
                        await sleep(3000);
                    } catch (e) {}

                    showLog(`[H10 ASIN] 步骤3: 等待最新结果加载...`);
                    
                    let exportBtn = await waitForElement(
                        () => Array.from(document.querySelectorAll('button')).find(el => {
                            let txt = (el.innerText || '').trim();
                            let isExportText = txt.includes('导出数据') || txt.includes('Export Data');
                            let isDisabled = el.disabled || el.hasAttribute('disabled');
                            return isExportText && !isDisabled; 
                        }),
                        "等待导出按钮可用",
                        45000 
                    );
                    
                    simulateRealClick(exportBtn); 
                    await sleep(1500); 
                    
                    let csvBtn = await waitForElement('div[data-testid="csv"]', "等待CSV选项菜单", 5000);
                    simulateRealClick(csvBtn);
                    
                    showLog(`✅ ASIN 数据 CSV 下载成功！`);
                    isSuccess = true;
                    
                } 
                // ============================================
                // 分支 2: H10 关键词模式
                // ============================================
                else if (platform === 'h10_magnet') {
                    showLog(`[H10 关键词] 步骤1: 清理输入框...`);
                    
                    let clearSvg = document.querySelector('svg[data-icon="circle-xmark"]');
                    if (clearSvg) {
                        let clearBtn = clearSvg.closest('button');
                        if (clearBtn) simulateRealClick(clearBtn);
                    }

                    let inputElement = await waitForElement(
                        () => document.querySelector('input[placeholder*="200"]') || Array.from(document.querySelectorAll('input')).find(el => (el.placeholder || '').includes('200')),
                        "等待 200词输入框 出现", 
                        5000
                    );

                    showLog(`[H10 关键词] 步骤2: 填入 ${batch.length} 个词组...`);
                    inputElement.focus();

                    let pasteText = batch.join('\n');
                    let nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                    nativeInputValueSetter.call(inputElement, pasteText);
                    inputElement.dispatchEvent(new Event('input', { bubbles: true }));
                    await sleep(200);
                    let dt = new DataTransfer();
                    dt.setData('text/plain', pasteText);
                    inputElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                    
                    await sleep(1500); 
                    
                    let searchBtn = await waitForElement('button[data-testid="analyzekeywords"]', "等待分析关键词按钮", 5000);
                    showLog(`[H10 关键词] 准备执行分析...`);
                    simulateRealClick(searchBtn);
                    
                    await sleep(3000);

                    try {
                        let newSearchBtn = await waitForElement(
                            () => Array.from(document.querySelectorAll('button')).find(el => {
                                let txt = (el.innerText || '').toLowerCase();
                                return txt.includes('运行新搜索') || txt.includes('run new search');
                            }), 
                            "等待拦截弹窗", 
                            3000 
                        );
                        simulateRealClick(newSearchBtn);
                        showLog(`ℹ️ 已绕过历史搜索记录弹窗`);
                        await sleep(3000);
                    } catch (e) {}

                    showLog(`[H10 关键词] 步骤3: 深度查询中，等待结果...`);
                    
                    let exportBtn = await waitForElement(
                        () => Array.from(document.querySelectorAll('button')).find(el => {
                            let txt = (el.innerText || '').trim();
                            let isExportText = txt.includes('导出数据') || txt.includes('Export Data');
                            let isDisabled = el.disabled || el.hasAttribute('disabled');
                            return isExportText && !isDisabled;
                        }),
                        "等待数据导出按钮可用",
                        45000
                    );
                    
                    simulateRealClick(exportBtn); 
                    await sleep(1500); 
                    
                    let csvBtn = await waitForElement('div[data-testid="csv"]', "等待CSV选项菜单", 5000);
                    simulateRealClick(csvBtn);
                    
                    showLog(`✅ 关键词数据 CSV 下载成功！`);
                    isSuccess = true;
                }
                // ============================================
                // 分支 3: Sif 模式 
                // ============================================
                else if (platform === 'sif') {
                    showLog(`[Sif] 批量极速填入...`);
                    let inputElement = document.querySelector('.search-input input') || document.querySelector('.typewriter-input-container input');
                    if (inputElement) {
                        let asinString = batch.join(','); 
                        inputElement.value = asinString;
                        inputElement.dispatchEvent(new Event('input', { bubbles: true }));
                        
                        await sleep(500);
                        let searchBtn = Array.from(document.querySelectorAll('button')).find(el => el.innerText.includes('搜 索'));
                        if (searchBtn) simulateRealClick(searchBtn);
    
                        let filterRetry = 0;
                        while (filterRetry < 6) { 
                            let noFilterBtn = Array.from(document.querySelectorAll('button')).find(el => el.innerText.includes('不过滤'));
                            if (noFilterBtn) {
                                simulateRealClick(noFilterBtn);
                                await sleep(500);
                                break;
                            }
                            await sleep(500);
                            filterRetry++;
                        }
    
                        while (window.__asin_auto_running) {
                            let downloadBtn = Array.from(document.querySelectorAll('span#title_btn, button')).find(el => 
                                (el.innerText || el.textContent || "").includes('下载标记结果')
                            );
                            if (downloadBtn) {
                                simulateRealClick(downloadBtn);
                                isSuccess = true;
                                showLog(`✅ 成功触发下载！`);
                                break; 
                            }
                            await sleep(1000);
                        }
                    } else {
                        throw new Error("找不到 Sif 输入框");
                    }
                }

                if (isSuccess && window.__asin_auto_running) {
                    let latestData = await new Promise(resolve => chrome.storage.local.get(['asinQueue'], resolve));
                    let latestQueue = latestData.asinQueue || [];
                    let newQueue = latestQueue.filter(item => !batch.includes(item));
                    await new Promise(resolve => chrome.storage.local.set({ asinQueue: newQueue }, resolve));
                    
                    showLog(`💾 已安全扣除，准备进入下一批... (剩余: ${newQueue.length})`);
                    await sleep(3000); 
                }

            } catch (error) {
                if (error.message === "STOPPED_BY_USER") break;
                
                showLog(`❌ 流程受阻 (${error.message})，5秒后重试...`, true);
                console.error("执行节点发生错误:", error);
                await sleep(5000); 
            }
        }
    }
}

async function injectAsinsToPage(asinString, platform) {
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    
    let selector = 'input';
    if (platform === 'sif') selector = '.search-input input';
    else if (platform === 'h10_cerebro') selector = 'input[placeholder*="10"]';
    else if (platform === 'h10_magnet') selector = 'input[placeholder*="200"]';

    let inputElement = document.querySelector(selector) || Array.from(document.querySelectorAll('input')).find(el => (el.placeholder || '').includes(platform === 'h10_magnet' ? '200' : '10'));
    
    if (inputElement) {
        if (platform.startsWith('h10')) {
            inputElement.focus();
            let formattedString = asinString.replace(/,/g, '\n');
            let nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            nativeInputValueSetter.call(inputElement, formattedString);
            inputElement.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(200);
            let dt = new DataTransfer();
            dt.setData('text/plain', formattedString);
            inputElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        } else {
            inputElement.value = asinString;
            inputElement.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }
}
