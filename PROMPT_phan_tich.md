# Prompt: Phân tích cách làm mod “Định vị 7 màu” (FFVN Android 1.131.3)

Bạn là chuyên gia reverse-engineering asset Unity/Android và đánh giá quy trình build mod.
Hãy phân tích cách làm dưới đây: điểm mạnh, rủi ro, lỗ hổng kiểm chứng và cách cải thiện.

## Bối cảnh
- Game: Free Fire VN Android 1.131.3, dữ liệu cache `contentcache/Optional/android`.
- Engine: Unity 2018.4.12f1 (một số bundle dùng 2022.3.47f1). Bundle UnityFS v6 (flags `0x43`,
  SerializedFile v17) và v8 (flags `0x243`, SerializedFile v22).
- Mục tiêu: mod hiển thị “định vị 7 màu” (X-Ray + outline + nhịp cầu vồng theo `_Time`)
  cho nhân vật và vũ khí, **không sửa `fileinfo`** và **không đổi kích thước file bundle**.
- Không có thiết bị chạy game trong môi trường build; chỉ kiểm chứng cấu trúc.

## Cách làm hiện tại
1. Parse bundle UnityFS thủ công (header big-endian, blocksInfo LZ4/LZ4HC, node
   SerializedFile + `.resS` + `.resource`), giải nén từng block.
2. Parse SerializedFile v17/v22: header, metadata, bảng object (`pathID`, `start`, `size`,
   `typeID`), external `.dll`/`CAB-...`; đọc từng object theo kiểu (Shader, Material, AssetBundle).
3. Với Shader XRay (`BRMobile/Special/XRay`, tên nội bộ `VietMagic`): thay nguyên object
   bằng object XRay 7.448 B đã vá GLSL (4 biến thể: outline/X-Ray × có/không `_CLIPPING_ON`),
   giữ nguyên `pathID` và vị trí trong bảng object.
4. Với Material: đọc `m_Shader` (fileID, pathID). Nếu trỏ tới shader “nông” của nhân vật/vũ khí
   trong bundle shader chính hoặc `commonab_shader` thì đổi sang một `pathID` XRay cùng bundle,
   thêm `_XRayColor`, `_OutLineColor`, `_OutLineWidth = 2.5` (bảng 7 màu cho thân, viền lệch 3).
   Bỏ qua material VFX/particle/scroll/glow để tránh quad XRay phủ kín màn hình.
5. `commonab_shader`: thay 25/49 shader object bằng XRay (14 slot trùng pathID bundle chính
   + 11 shader “đồ” dùng chung như Diffuse, Bumped Specular, CutOff..., Fur).
6. Dựng lại SerializedFile (data 8-align với v17, 4-align với v22), dựng lại UnityFS với
   blocksInfo/block nén LZ4 HC, rồi **zero-pad về đúng kích thước file gốc**.
7. Kiểm chứng: nạp lại bundle, parse lại, so sánh từng object (object không vá phải giống
   byte-for-byte), material vá parse lại đúng 3 property + shader XRay, pathID giữ thứ tự,
   `unzip -t`, và `glslangValidator -S frag` cho GLSL đã vá.

## Hãy phân tích
1. Cách thay object shader/material giữ nguyên `pathID`: đúng/sai ở đâu, ảnh hưởng gì tới
   reference `fileID` của material và external `CAB`?
2. Zero-pad về đúng kích thước gốc: có thực sự an toàn với loader Unity/FF không? Khi nào
   loader đọc thừa padding hoặc kiểm tra hash?
3. Giữ `fileinfo` gốc khi nội dung bundle đã đổi: rủi ro gì (hash, CRC, chữ ký) và cách
   kiểm tra xem game có xác thực không?
4. Rủi ro khi biến material solid thành XRay (mất texture/ánh sáng, depth/blend, ZTest Always):
   material nào nên loại trừ, làm sao phát hiện quad che màn hình?
5. Lỗ hổng kiểm chứng lớn nhất (chưa thử trong game) và thiết kế thí nghiệm tối thiểu để
   kiểm chứng trên máy thật an toàn (logcat, bundle nào, thứ tự cài).
6. Cách cải thiện: có nên vá theo tên shader thay vì pathID? Có nên giữ texture gốc và chỉ
   thêm outline/rim thay vì thay cả shader? Đánh đổi độ rõ khi xuyên tường vs thẩm mỹ.
7. Nêu thứ tự ưu tiên 3 việc nên làm tiếp, kèm lý do.
