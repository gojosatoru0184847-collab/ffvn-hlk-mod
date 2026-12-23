# FFVN Shader Maker

Công cụ web tĩnh (offline, không CDN) để **học / nghiên cứu** shader nhân vật trích từ bundle Free Fire VN 1.135.1 (OB56).

## Mở nhanh

- Mở trực tiếp `tool/index.html` bằng trình duyệt (Chrome / Edge / Firefox / Safari). Không cần server, không cần mạng. Mở tool sẽ tự mở sẵn shader nhân vật chính (`BRMobile/Avatar/DefaultAvatarCutOff_Cartoon`) và hiển thị ngay nhân vật + súng trên mô hình low-poly tự dựng; bấm logo để về trang chủ (thêm `?welcome=1` để mở trang chủ).
- Hoặc chạy server tĩnh nếu muốn: `cd tool && python3 -m http.server 8765` rồi vào `http://127.0.0.1:8765/`.

## Tính năng

| Khu vực | Nội dung |
|---|---|
| **Sidebar — Shader** | 144 shader: tìm kiếm theo tên, nhóm, tên property hoặc keyword; lọc theo nhóm; chip **★ Yêu thích** và **🕘 Gần đây**; bấm ★ trên từng dòng để đánh dấu yêu thích (không mở shader). |
| **Sidebar — Material** | 21 material mẫu trích từ bundle avatar/pet. Bấm để mở shader và nạp lại properties, keywords, texture, ban đêm, outline. |
| **Sidebar — Tổng quan** | Lối tắt tới 4 mục của trang Tổng quan, kèm danh sách yêu thích và lịch sử xem gần đây (lưu trong trình duyệt). |
| **Trang chủ** | Thống kê nhanh toàn bộ dữ liệu (shader, GLSL, material, keyword, property, biến thể), nút chọn shader đầu tiên / mở Tổng quan. Bấm logo để về trang chủ. |
| **Tổng quan dữ liệu** | 4 mục: **Bảng shader** (144 dòng, sắp xếp theo cột, tìm kiếm, lọc nhóm / chỉ có GLSL / chỉ yêu thích / keyword / property, tải CSV), **Material mẫu** (tìm kiếm, xem từng thuộc tính đã lưu, mở shader, áp dụng, tải `.json` từng material hoặc tất cả), **Chỉ mục keyword** (71 keyword, số shader & subprogram, lọc nhanh shader dùng keyword), **Chỉ mục property** (562 property, kiểu, số shader, giá trị mặc định ví dụ, lọc nhanh shader). |
| **Tạo & Xem trước** | Sửa Properties thật (Range, Color + gõ hex, Float, Int, Vector, Texture, Cube). Đếm số property **đã sửa** so với mặc định, nút **Đã sửa** để chỉ hiện các property đã sửa, nút **↺** hoàn tác riêng từng property, nút **🎲** ngẫu nhiên hoá Range/Color, nút **Mặc định** đặt lại toàn bộ. Xem mô phỏng trên nhân vật + súng (mô hình low-poly tự dựng, không phải model gốc trong game) / cầu / trụ / vòng 3D: WebGL1 khi trình duyệt hỗ trợ, tự chuyển Canvas 2D khi mất context. **Màu** tuỳ chọn (kèm 🎲 và **Tự động**), **Nền** (Tối / Studio / Hoàng hôn / Bắc cực / Neon), texture thủ tục hoặc ảnh tự tải lên, các nút bật/tắt mô phỏng (ban đêm, spectator, outline, lưới, xoay), chip hiệu ứng nhận diện từ shader, và **Cầu vồng 7 màu** (mô phỏng hiệu ứng đóng gói dvi mà công cụ tạo: `out.rgb = clamp(o*0.30 + rainbow*(0.55+0.80*lum) + vec3(0.05), 0, 1)`). Nút **📷** chụp ảnh PNG của khung xem, nút **⛶** xem toàn màn hình (Esc để thoát). |
| **Keyword & Render state** | Bật/tắt keyword thật của shader (keyword hệ thống của Unity được khoá và không xuất ra file). Render state (Cull / ZTest / ZWrite / Blend / ColorMask) được suy luận theo thứ tự: text shader → property material (`_Cull`, `_ZTest`, `_ZWrite`, `_SourceAlpha`/`_DestAlpha`…) → heuristic, và luôn có thể ghi đè thủ công. |
| **Cấu trúc** | Tổng quan, Properties gốc, cây SubShader / Pass / SubProgram, keyword và các biến thể đã biên dịch. |
| **GLSL** | Xem GLSL đã dịch ngược (hlslcc) theo biến thể keyword; chọn Cả hai / Vertex (vp) / Fragment (fp); tô màu cú pháp; bật/tắt xuống dòng; copy; tải `.glsl`; tải **tất cả biến thể** vào một file `.glsl.txt`. |
| **Xuất / Nhập** | Tải `.shader` (template ShaderLab CG đơn giản cho project Unity của riêng bạn), `.material.json` (kiểu FFVN), `.material.txt` (dạng key: value), `.md` (báo cáo phân tích + cấu hình hiện tại), hoặc copy JSON. Nút **📥 Nhập** nạp lại `material.json` / material mẫu / cấu hình chia sẻ đã lưu. |
| **Chia sẻ liên kết** | Nút **🔗** mã hoá toàn bộ cấu hình đang chỉnh (shader, property đã sửa, keyword, render state, màu, nền, dáng, các tuỳ chọn xem trước) vào hash `#cfg=…` và copy liên kết. Mở liên kết đó sẽ tự khôi phục cấu hình; chọn shader khác sẽ xoá hash. |
| **Điều hướng nhanh** | Nút **‹ ›** chuyển shader trước/sau trong danh sách đang lọc (hoặc toàn bộ nếu không lọc); nút **🎲** trên thanh tiêu đề mở shader ngẫu nhiên. |

## Phím tắt

| Phím | Tác dụng |
|---|---|
| `/` | Tập trung ô tìm shader |
| `?` | Mở bảng hướng dẫn |
| `F` | Bật/tắt yêu thích shader đang xem |
| `R` | Mở shader ngẫu nhiên |
| `←` / `→` | Shader trước / sau trong danh sách đang lọc |
| `1` / `2` / `3` | Chuyển tab Tạo & Xem trước / Cấu trúc / GLSL |
| `Esc` | Đóng modal, thoát toàn màn hình, đóng menu xuất hoặc sidebar |

Phím tắt không kích hoạt khi đang gõ trong ô nhập liệu.

## Lưu trong trình duyệt

- Yêu thích: `localStorage["ffvn_sm_favs_v1"]` (mảng id shader).
- Lịch sử xem gần đây: `localStorage["ffvn_sm_recent_v1"]` (tối đa 8 id, mới nhất trước).

## Cấu trúc thư mục

```
tool/
├── index.html      # Giao diện
├── style.css       # Theme tối, responsive (desktop + mobile)
├── character.js     # Mô hình nhân vật + súng low-poly (dùng chung cho WebGL và Canvas 2D)
├── preview.js      # Renderer WebGL1 + fallback Canvas 2D + snapshot PNG
├── app.js          # Toàn bộ logic UI, state, tổng quan, chia sẻ, export/import
├── data.js         # Dataset sinh sẵn: window.FFVN_DATA = {...} (~5 MB)
├── build_data.py   # Script sinh lại data.js từ dữ liệu đã trích
└── README.md
```

Sinh lại dữ liệu: `python3 tool/build_data.py` (khoảng 35 giây).

## Giới hạn cần biết (trung thực)

- **Chỉ dùng cho học tập / nghiên cứu.** Công cụ không repack, không ghi đè bundle của game.
- Dữ liệu trích từ bundle UnityFS: GLSL là bản **đã biên dịch rồi dịch ngược** (tên biến dạng `u_xlat*`), không phải source ShaderLab gốc.
- 12/144 shader chỉ có trong bundle avatar/pet (Cloth, DefaultAvatar, Skin…) không kèm GpuProgram nên **không có GLSL** (`hasGlsl:false`); phần Form vẫn hiển thị properties/pass/keyword, các giá trị bounds mặc định lấy từ file cấu trúc hoặc suy luận và có ghi chú rõ.
- **Bản xem trước là mô phỏng theo tham số** để minh hoạ tác dụng của property (ánh sáng, texture thủ tục, hiệu ứng), không chạy GLSL gốc của game nên không thể giống 100% trong game.
- **Mô hình nhân vật + súng** là bản mô phỏng low-poly tự dựng trong `tool/character.js` (tạm thời cầm súng, tạo từ khối hình học cơ bản) — **không phải model gốc từ game**; đây chỉ là ảnh minh hoạ, không ảnh chụp model thật.
- Ảnh chụp preview là ảnh mô phỏng (Canvas/WebGL) ghép trên nền gradient đang chọn, không phải ảnh render từ game.
- Liên kết chia sẻ lưu cấu hình trong hash URL; ảnh texture tự tải lên không nằm trong liên kết (trình duyệt không cho nhúng đường dẫn file nội bộ) — chỉ tên ảnh và loại texture được ghi nhớ.
- Yêu thích / lịch sử xem lưu cục bộ trong trình duyệt đang dùng, không đồng bộ giữa các thiết bị.
- File `.shader` xuất ra là template CG đơn giản đã lược bỏ để học / dùng trong project Unity riêng, không dùng để repack hay ghi đè bundle.
- Blend mode trong bản xem trước chỉ hỗ trợ các tổ hợp phổ biến: `Opaque`, `SrcAlpha OneMinusSrcAlpha`, `SrcAlpha One`, `One One`, `One OneMinusSrcAlpha`.

## Bản định vị 7 màu (mod Android 1.135.1 & 1.131.3) — `tool/mod_adr/` + `tool/mod_cc/` + `tool/mod_heavy/`

Thương hiệu: **HLK mod (hoanglam)**.

Ngoài công cụ học tập, thư mục này còn chứa 3 gói mod **“Định vị 7 màu”** (X-Ray + outline + nhịp cầu vồng) cho Free Fire VN Android: 2 gói shader-only (1.135.1 và 1.131.3) và 1 gói đầy đủ “xanh đồ + súng” cho 1.131.3. Gói 1.135.1 và 1.131.3 chỉ dùng đúng cho phiên bản tương ứng, không trộn lẫn.

| File | Nội dung |
|---|---|
| `DinhVi7Mau_FFVN_ADR_1.135.1.zip` (trong `Download/Zalo`, 571.239 B) | Gói Android **1.135.1 (OB56)**, dựng từ `FFVN ADR 7 màu.zip`: `com.garena.ffvn/files/contentcache/Optional/android/fileinfo` + `.../gameassetbundles/shaders.aAAwqINVg4UjewnSTrS0QWMxEE8~3D` + `README_DinhVi7Mau_FFVN_ADR_1.135.1.txt`. Bundle 1.036.784 B, SerializedFile v22, 175 object. SHA-256 zip `9d0ce568…9639c4e`; bundle `772e4016…3cb3a6`. |
| `DinhVi7Mau_FFVN_Android_1.131.3.zip` (trong `Download/Zalo`, 588.712 B) | Gói Android **1.131.3 (contentcache, `versioninfo` = `1313_ASTC` / `1215`)**, dựng từ `contentcache/Optional/android`: `fileinfo` gốc (132.788 B, CRC32 `7470296a`, giữ nguyên) + bundle shader đã thay 47 slot bằng XRay 7 màu từ gói 1.135.1 + `README_DinhVi7Mau_FFVN_Android_1.131.3.txt`. Bundle 1.036.784 B, CRC32 `0c9356c6`, SHA-256 `73598aa4…c90b5d0`, SerializedFile v22, 175 object. SHA-256 zip `5b327db2…a33660c`. |
| `DinhVi7Mau_FFVN_Android_1.131.3_Heavy_xanhdo_sung.zip` (trong `Download/Zalo`, 417.704.621 B) | Gói Android **1.131.3 đầy đủ “xanh đồ + súng”**, dựng từ `contentcache/Optional/android`: 188 file asset = `fileinfo` gốc + 124 bundle vũ khí + 61 bundle avatar + shaders chính (bản đã vá của gói shader-only) + `optionalavatarres_commonab_shader` đã vá + `README_…_Heavy_xanhdo_sung.txt`. 184 bundle vá, 4.158 material nông được gán XRay + 3 property màu. SHA-256 zip `6f1791ba…c2f47d`. |
| `tool/dinh_vi.html` | Trang giới thiệu offline 3 gói: mô phỏng Canvas 2D hiệu ứng X-Ray + outline 7 màu, bảng 10 material, chọn gói, cấu trúc gói đầy đủ, so sánh nguồn, cách cài, kết quả kiểm chứng. |
| `tool/mod_adr/build_dinhvi7mau.py` | Script dựng lại gói 1.135.1 + zip từ `FFVN ADR 7 màu.zip` (kèm `lib/` parser v22, LZ4, ShaderParser22). Chạy: `python3 tool/mod_adr/build_dinhvi7mau.py`. |
| `tool/mod_cc/build_dinhvi7mau_cc.py` | Script dựng lại gói 1.131.3 + zip từ `contentcache/Optional/android` và 47 object XRay 7 màu trong gói 1.135.1 (dùng lại `tool/mod_adr/lib/`). Chạy: `python3 tool/mod_cc/build_dinhvi7mau_cc.py`. |
| `tool/mod_heavy/build_heavy.py` (+ `dv_heavy.py`, `dv_lib.py`, `package_heavy.py`) | Dựng gói đầy đủ 1.131.3: vá shaders chính, `commonab_shader`, 61 bundle avatar và 123 bundle vũ khí; zero-pad mỗi bundle về đúng kích thước gốc; đóng gói cả 3 zip. Chạy: `python3 tool/mod_heavy/build_heavy.py && python3 tool/mod_heavy/package_heavy.py`. |
| `tool/mod_maker.html` (+ `mod_maker.js`, `mod_maker_core.js`, `mod_maker_test.js`) | Web tool tĩnh (không server, không CDN) vá XRay 7 màu cho bundle FFVN 1.131.3 ngay trong trình duyệt: chọn thư mục, kiểu màu (7 màu tự động / 1 màu), độ đậm, độ mờ (alpha), độ dày viền; xuất ZIP + báo cáo. Core JS được oracle test với bản Python (`node tool/mod_maker_test.js`): SerializedFile giống hệt. Mở `tool/mod_maker.html`. |
| `tool/mod_adr/out/`, `tool/mod_cc/out/`, `tool/mod_heavy/out/` | Bundle, `fileinfo`, `README` và `build_report.json` của lần build gần nhất từng gói. |

Thay đổi so với bundle gốc từng phiên bản:

- **1.135.1 (ADR)**: 47 bản sao VietMagic của `BRMobile/Special/XRay` × 4 body GLSL = **188 body** được vá: fragment pass outline dùng `_OutLineColor.rgb`, fragment pass X-Ray dùng `_XRayColor.rgb` + nhịp cầu vồng 7 màu theo `_Time.y` (`col = (base*0.78 + rb*0.52)*1.18`). Bản gốc hard-code vàng/lam, bỏ qua rgb của 2 property này. 10 material trỏ tới XRay được gán `_XRayColor` / `_OutLineColor` / `_OutLineWidth = 2.5` theo bảng 7 màu (đỏ, cam, vàng, lục, lam, chàm, tím; viền tương phản). Chỉ 57/175 object thay đổi (47 shader + 10 material); 103 shader còn lại, 3 bản sao `UI/Glass`, 11 material khác, `AssetBundle`, `fileinfo` giữ nguyên byte-for-byte.
- **1.131.3 (contentcache)**: bundle gốc 1.131.3 (flags `0x243`, LZ4HC blocksInfo + blocks) có 175 object = 153 Shader (tên rỗng) + 21 Material + 1 AssetBundle, **không có shader XRay/VietMagic**; thứ tự 175 pathID trùng khớp với bundle 1.135.1. Gói thay đúng 47 slot shader stock bằng 47 object `BRMobile/Special/XRay` 7 màu đã vá từ gói 1.135.1, gán 3 property cho 10 material (idx 17, 43, 44, 52, 53, 78, 104, 105, 138, 157 — trỏ tới 4 slot 76, 81, 119, 127 nay là XRay). Giữ nguyên 106 shader còn lại, 3 slot UI/Glass (71, 93, 100 — **không** chép 3 bản UI/Glass của bản 1.135.1), 11 material khác, `AssetBundle` và `fileinfo` gốc. Dựng lại SerializedFile v22 (2.148.900 B), LZ4 HC 17 block (617.580 B logical) + zero-pad đúng 1.036.784 B để khớp dòng `shaders` trong `fileinfo`. Chỉ 57/175 object thay đổi (47 shader + 10 material), 118 object giống byte-for-byte.
- **1.131.3 (gói đầy đủ)**: dựng từ `contentcache/Optional/android`, phủ XRay rộng lên đồ + súng thay vì chỉ bundle shaders chính. `optionalavatarres_commonab_shader`: thay 25/49 shader object bằng object XRay 7.448 B (14 slot trùng pathID với bundle chính + 11 shader “đồ” dùng chung: Diffuse, Bumped Specular, CutOffTwoSidesColor, Fur…), giữ 24 shader VFX/particle/UI + 4 material còn lại. 61 bundle avatar: 309 material nông (trang phục/tóc/da) được gán XRay + `_XRayColor` / `_OutLineColor` / `_OutLineWidth = 2.5`; 123 bundle `optionalab_weapon_*` / `optionalab_legendweapon_*`: 3.849 material nông. Tổng **4.158 material** (1.192 material đổi shader sang slot XRay, 2.923 material vốn đã trỏ slot XRay chỉ thêm 3 property, 43 material dùng shader SELF được thay bằng XRay). Bộ màu theo thứ tự k: thân `PALETTE[k % 7]`, viền `PALETTE[(k + 3) % 7]`. Vật liệu VFX/particle/scroll/glow bị bỏ qua để không phủ kín màn hình. Mỗi bundle được dựng lại rồi **zero-pad về đúng kích thước gốc**, nên tên file + `fileinfo` gốc vẫn dùng được. 23 bundle không hỗ trợ (15 avatar + 8 vũ khí: Unity 2022.3.47f1 hoặc file rỗng) được giữ nguyên, không có trong zip; `optionalab_weapon_base` không có material nông cần vá.
- **Kiểm chứng**: 2 gói shader-only: 175/175 object parse sạch, 153/153 shader parse + giải mã OK, 21/21 material round-trip byte, 4/4 kiểu GLSL đã vá qua `glslangValidator -S frag`, 188 body đã vá; `fileinfo` giữ nguyên (dòng `shaders,aAAwq…=,1036784,3,…`); `unzip -t` OK; 47 object XRay của gói 1.131.3 giống hệt object tương ứng trong gói 1.135.1 và pathID 175/175 trùng thứ tự. Gói đầy đủ: 184/184 bundle vá được nạp lại + parse lại thành công, số object và thứ tự pathID giữ nguyên, object không vá giống byte-for-byte, material vá parse lại đúng shader XRay + 3 property, 188/188 file asset trong zip đúng kích thước gốc và khớp từng byte với cây build; `unzip -t` OK.

Giới hạn & cảnh báo (ghi rõ trong zip, trang `dinh_vi.html` và README trong từng zip):

- **Kiểm chứng trong game**: người dùng đã thử gói đầy đủ 1.131.3 trên máy thật và báo hoạt động (thấy địch, đồng đội, tường keo) — đây là báo cáo người dùng, môi trường dựng gói không có thiết bị để kiểm chứng độc lập; 2 gói shader-only chưa được thử. Mod can thiệp hiển thị (X-Ray) có thể vi phạm ToS và bị khóa tài khoản; không có và không thêm thành phần chống ban.
- Chỉ dành cho **Android**: gói 1.135.1 dùng cho game 1.135.1 (OB56); gói 1.131.3 dùng cho game 1.131.3 có `versioninfo` `1313_ASTC` / `1215`. Không dùng cho iOS, không trộn 2 gói.
- Zip `dvi-ffvn-ob56 xanh đồ+súg.zip` (nhãn iOS 1.135.6 nhưng đường dẫn bên trong theo layout Android) bị khóa ZipCrypto, đã thử ~6,1 tỷ lượt mật khẩu không khớp; chỉ đọc được tên/kích thước/CRC entry nên **không có thành phần DVI** trong cả 3 gói. Gói đầy đủ hiện tại là bản dựng lại từ contentcache 1.131.3 (4 bundle avatar stock + `commonab_shader` + vũ khí), **không phải bản sao DVI**: DVI có ~83 bundle avatar, cache 1.131.3 có 76, nên độ phủ và hiệu ứng cụ thể sẽ khác DVI. Gói đầy đủ thay 188 file; nếu game kiểm tra toàn vẹn/hash ngoài kích thước, mod có thể không có tác dụng hoặc gây lỗi.
- Trang `dinh_vi.html` chỉ mô phỏng hiệu ứng bằng Canvas 2D, không chạy GLSL thật của game.

## Bom Keo Anh That Multi — `tool/build_gloo_photo_multi.py` + `gloo_anh_that.html`

Thương hiệu: **HLK mod (hoanglam)**.

Mod thay toàn bộ texture bom keo (Gloo Wall) có trong 76 bundle của `contentcache/Optional/android` bằng ảnh user: chân dung vuông 512×512 căn giữa, nền làm mềm, không lặp. Bao gồm 341 texture diffuse và 687 material IceWall; 329 tên skin unique. Script: `tool/mod_heavy/build_gloo_photo_multi.py`; trang giới thiệu offline: `tool/gloo_anh_that.html` (hoặc tại `Download/Zalo/gloo_anh_that.html`). Zip: `HLK_BomKeo_AnhThat_Multi_1.131.3.zip` (218.120.843 B, sha256 `03a6f055dab1f7a477b1a1e4793c391c791b1fba9b7fd6db6c78a878a2156048`) trong `Download/Zalo` (không đưa ảnh thật lên repo).
