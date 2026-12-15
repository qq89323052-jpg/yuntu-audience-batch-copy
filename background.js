const HIDDEN_KEY = "yuntuAudienceBatchHidden";

chrome.action.onClicked.addListener(() => {
  chrome.storage.local.get([HIDDEN_KEY], (result) => {
    chrome.storage.local.set({ [HIDDEN_KEY]: !result[HIDDEN_KEY] });
  });
});
