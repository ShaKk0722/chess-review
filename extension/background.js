// Mở trang phân tích (trang riêng của extension, KHÔNG chạy trên chess.com).
const APP = chrome.runtime.getURL('app/index.html');

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'analyze' && typeof msg.url === 'string') {
    chrome.tabs.create({
      url: `${APP}?url=${encodeURIComponent(msg.url)}`,
      index: sender.tab ? sender.tab.index + 1 : undefined,
    });
  }
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: APP }));
