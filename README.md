# Phân tích ván cờ chess.com (extension Chrome)

Extension thêm nút **♞ Phân tích** vào trang ván đấu trên chess.com. Bấm vào thì ván được mở ở **tab riêng**, phân tích bằng Stockfish 19 chạy ngay trên máy bạn: không giới hạn số ván, không cần tài khoản trả phí.

- Xếp loại từng nước: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder.
- Nước tốt nhất lẽ ra nên đi (mũi tên xanh lá) và 3 nước đề xuất kèm chuỗi biến cho mỗi thế cờ.
- Độ chính xác (accuracy) của mỗi bên, thanh lợi thế, biểu đồ lợi thế, tên khai cuộc.

## Cài đặt (một lần)

1. Mở Chrome (hoặc Edge, Cốc Cốc, Brave), vào `chrome://extensions`.
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén), chọn thư mục `extension` trong thư mục này.
4. (Nên làm) Ghim extension lên thanh công cụ. Bấm icon bàn cờ để mở trang phân tích bất cứ lúc nào.

## Bản web (không cần cài)

Trang phân tích được đăng lên GitHub Pages tự động mỗi khi push lên nhánh `main` (xem [.github/workflows/pages.yml](.github/workflows/pages.yml)). Mở link, nhập username chess.com là dùng được, kể cả trên điện thoại.

## Gửi extension cho bạn bè

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack-extension.ps1
```

Lệnh trên tạo `dist/chess-review-extension-<phiên bản>.zip`. Bạn bè giải nén, rồi làm theo phần **Cài đặt** ở trên, chọn thư mục `extension` vừa giải nén. Khi có bản mới, nhớ tăng `version` trong [extension/manifest.json](extension/manifest.json) trước khi đóng gói.

## Sử dụng

- **Từ chess.com:** mở một ván đã chơi xong, bấm nút **♞ Phân tích** ở góc dưới bên phải.
- **Từ trang phân tích:** nhập username chess.com để xem danh sách ván gần đây, dán link ván, hoặc dán PGN.
- Phím tắt: `←` `→` để xem từng nước, `Home` / `End` để về đầu / cuối ván, `F` để lật bàn cờ.
- Rê chuột lên một nước đề xuất để xem mũi tên trên bàn cờ.
- **Độ sâu**: 14 là mặc định. Chọn 16–18 thì chính xác hơn nhưng chậm hơn (khoảng 1–3 phút mỗi ván).

## An toàn với chess.com (fair-play)

- Script chạy trên chess.com **chỉ thêm một nút**. Không có engine, không đọc bàn cờ, không thay đổi trang.
- PGN chỉ được lấy từ **archive công khai** của chess.com (`api.chess.com`), nơi chỉ chứa **ván đã kết thúc**. Ván đang diễn ra sẽ bị từ chối.
- **Không bao giờ** dùng công cụ phân tích trong lúc đang chơi. Đó là gian lận và tài khoản sẽ bị khóa.

## Ghi chú

- Công thức xếp loại của chess.com không công khai. Ở đây dùng cách mô phỏng dựa trên mức tụt "tỉ lệ thắng" sau mỗi nước, nên nhãn và độ chính xác sẽ **gần giống chứ không trùng 100%** với chess.com. Trang có hiện thêm accuracy của chess.com (nếu có) để bạn so sánh.
- Ván vừa chơi xong có thể mất vài phút mới xuất hiện trong archive. Nếu báo "Không tìm thấy ván", hãy đợi chút rồi thử lại.
- Sau khi sửa code, vào `chrome://extensions` và bấm nút ↻ (Reload) của extension.

## Cấu trúc

```
extension/
  manifest.json        Cấu hình extension (Manifest V3)
  content.js/.css      Nút "Phân tích" trên chess.com
  background.js        Mở tab phân tích
  app/                 Trang phân tích
    index.html, app.js, app.css
    lib/engine.js      Giao tiếp UCI với Stockfish
    lib/classify.js    Thuật toán xếp loại nước đi, độ chính xác, phát hiện thí quân
    lib/chesscom.js    Lấy ván từ API chess.com
    lib/board.js       Vẽ bàn cờ, mũi tên
    lib/openings.js    Dữ liệu khai cuộc (lichess-org/chess-openings, CC0)
    lib/chess.js       chess.js (BSD-2)
    stockfish/         Stockfish 19 lite WASM (GPLv3)
    pieces/            Bộ quân cburnett (CC BY-SA 3.0)
```
