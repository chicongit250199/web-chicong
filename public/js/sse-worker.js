// Kết nối thông báo (SSE) dùng chung cho mọi tab của 1 trình duyệt.
// Trình duyệt chỉ mở tối đa 6 kết nối tới 1 máy chủ (HTTP/1.1): mỗi tab giữ 1 SSE riêng thì mở 5–6 tab
// là hết chỗ, trang mới phải xếp hàng chờ 10–20 giây. Worker này giữ đúng 1 SSE rồi chuyển tin cho các tab.
'use strict';
var ports = [];
var es = null;
var url = null;
var live = false;
var retryT = null;

function post(msg) {
  ports.forEach(function (p) { try { p.postMessage(msg); } catch (e) { /* tab đã đóng */ } });
}

function open() {
  if (es || !url || !ports.length) return;
  es = new EventSource(url);
  es.onopen = function () { live = true; post({ t: 'live', v: true }); };
  es.onerror = function () {
    live = false; post({ t: 'live', v: false });
    // Máy chủ trả lỗi (hết phiên, khởi động lại...) → EventSource dừng hẳn: tự thử lại sau 10 giây
    if (es && es.readyState === 2) {
      es = null;
      clearTimeout(retryT);
      retryT = setTimeout(open, 10000);
    }
  };
  es.addEventListener('notification', function (ev) { post({ t: 'n', d: ev.data }); });
}

function close() {
  clearTimeout(retryT);
  if (es) { es.close(); es = null; }
  live = false;
}

self.onconnect = function (e) {
  var port = e.ports[0];
  ports.push(port);
  port.onmessage = function (m) {
    var d = m.data || {};
    if (d.t === 'hello') {
      if (d.url && d.url !== url) { close(); url = d.url; }
      port.postMessage({ t: 'live', v: live });
      open();
    } else if (d.t === 'bye') {
      ports = ports.filter(function (p) { return p !== port; });
      if (!ports.length) close(); // không còn tab nào: đóng kết nối
    }
  };
  port.start();
};
