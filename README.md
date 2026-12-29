# Phố Phường

Game cờ tỷ phú HTML5 tiếng Việt cho một người chơi cùng 4–8 bot. Bàn cờ 40 ô có địa danh, biểu giá, thẻ và minh họa riêng của Phố Phường.

## Chạy game

Cần Node.js 20 trở lên. Chạy lệnh sau rồi mở [bàn cờ](http://127.0.0.1:4173/).

```sh
npm start
```

Game chạy trên trình duyệt có WebAssembly SIMD. Tệp `assets/risk.wasm` đã được dựng sẵn. Có thể đổi cổng bằng `npm start -- --port 8080`. Khi triển khai tĩnh, phục vụ `index.html`, `src/` và `assets/` với MIME `application/wasm` cho tệp Wasm.

## Chơi một ván

- Mở **Ván mới** để chọn từ 4 đến 8 bot. Mỗi người bắt đầu với 1.500 xu. Ván kết thúc khi còn một người chưa phá sản.
- Bấm **Tung xúc xắc** hoặc phím **R**. Khi đáp xuống một tài sản chưa có chủ, mua theo giá niêm yết hoặc tham gia đấu giá. Ngân hàng tự thu tiền thuê của các tài sản chưa thế chấp.
- Bấm một ô tài sản để xem chủ sở hữu và trả giá mua lại từ người chơi khác. Chủ đất có thể chấp nhận hoặc từ chối. Đất có công trình, trụ sở, đang thế chấp hoặc đang bảo đảm khoản vay bị khóa giao dịch. Khi ngân hàng thu hồi đất, người thắng đấu giá nhận cả công trình còn trên đất.
- Trên điện thoại, bảng thao tác tự hiện ở cạnh dưới khi đến lượt bạn. Có thể thu gọn bảng để xem toàn bộ bàn cờ rồi bấm **Mở bảng lượt chơi** để quay lại.
- Khi không đủ tiền thanh toán, chọn **Khất nợ 3 vòng** để ngân hàng ứng phần thiếu và ghi số dư âm. Thu nhập tự bù số dư này. Các khoản khất tiếp theo dùng chung hạn gốc. Đầu vòng đến hạn, người chơi phải huy động đủ tiền hoặc phá sản.
- Mở **Danh mục tài sản** hoặc bấm một ô trên bàn cờ để xem biểu giá thuê. Xây đều trong bộ màu cho đến khi có bốn nhà trên mỗi ô, rồi đổi từng ô sang khách sạn. Các mẫu 3D phân biệt từng cấp ngay trên bàn cờ.
- Bán công trình, thế chấp hoặc chuộc tài sản trong danh mục. Dùng **Thương lượng** để trao đổi tiền, tài sản hoặc thẻ ra tù với bot. Bot cũng chủ động trả giá tài sản của bạn, ưu tiên ô giúp hoàn tất bộ màu. Chọn **Đồng ý bán** hoặc **Từ chối** khi nhận đề nghị.
- Chọn **Tốc độ bot** để chuyển giữa 1×, 2× và 4×. Trình duyệt tự lưu ván. Ván từ bàn 28 ô được chuyển sang các vị trí tương ứng trên bàn 40 ô, giữ bản lưu cũ trong khóa riêng.

Phố Phường triển khai các cơ chế của luật cờ tỷ phú cổ điển trên bàn cờ nguyên bản của dự án. [Tài liệu luật tham chiếu của Hasbro](https://instructions.hasbro.com/en-us/instruction/monopoly-board-game-classic-game-with-storage-tray-and-larger-tokens-family-games-8)

## Chế độ Kinh doanh

Chọn **Ván mới → Kinh doanh** rồi mở **Tài chính**. Các giá trị dưới đây dùng xu trong game.

- **Công ty.** Chọn bán lẻ, vận tải hoặc tiện ích và đặt mỗi trụ sở trên đất của bạn đã xây nhà và chưa thế chấp. Mỗi người có thể sở hữu nhiều công ty TNHH và tối đa một công ty cổ phần. Mở công ty TNHH cần nhà cấp 1 trở lên và 250 xu. Lợi nhuận vận hành được trả vào tiền mặt và có thể thanh lý công ty lấy nửa chi phí đầu tư. Mở công ty cổ phần cần nhà cấp 3 trở lên. Công ty niêm yết ngay khi mở, mặc định 100 cổ phiếu giá 10 xu/cổ phiếu. Người sáng lập góp đủ vốn phát hành và nắm giữ toàn bộ cổ phiếu ban đầu. Kho sàn của mã mới bắt đầu với 0 cổ. Lãi vận hành và chi phí mở rộng của công ty niêm yết được hạch toán vào vốn công ty.
- **Cổ tức.** Mỗi 3 vòng, có thể trả toàn bộ lợi nhuận dương bằng tiền mặt từ vốn công ty hoặc phát thêm cổ phiếu theo tỷ lệ lợi nhuận trên vốn đầu kỳ. Chia theo tỷ lệ nắm giữ lúc chốt, gồm cả cổ ký quỹ, và làm tròn theo xu hoặc cổ phiếu nguyên. Bán hết trước kỳ chốt thì cổ tức của bạn bằng 0. Muốn nhận lại, bạn cần mua trước kỳ chốt tiếp theo. Phần cổ tức của cổ phiếu trong kho thuộc về sàn. Ví dụ, lãi 100 xu trên vốn đầu kỳ 1.000 xu thì trả 100 xu hoặc phát 10 cổ cho mỗi 100 cổ đang lưu hành. Giá tham chiếu sau khi phát cổ phiếu giữ nguyên tổng giá trị thị trường tại thời điểm chia. Có thể hoãn một kỳ và cộng 10% cho phương án chi trả kỳ sau. Kỳ lỗ hoặc hòa vốn chỉ thanh toán phần đã hoãn nếu có.
- **Vay vốn.** Mỗi tài sản chưa thế chấp có hạn mức 40% giá niêm yết. Khoản vay có lãi 3% mỗi vòng, làm tròn lên theo xu, và đáo hạn sau 5 vòng. Có thể trả từng phần trước hạn. Tài sản bảo đảm vẫn thu tiền thuê. Khi thiếu tiền trả gốc lúc đáo hạn, bạn có thể huy động vốn hoặc giao tài sản bảo đảm cho ngân hàng nếu tài sản đó đang trống trụ sở.
- **Cổ phiếu.** Sàn mở với 10 công ty có lĩnh vực ngẫu nhiên. Kho ban đầu của mỗi mã có 100 cổ cho mỗi người tham gia ván, ví dụ 500 cổ với 5 người. Ván lưu cũ còn ở vòng 1 được bổ sung phần chênh lệch, có tính đến số cổ đã mua. Mua thường và mua ký quỹ chỉ lấy cổ phiếu từ kho sàn. Mỗi lệnh bán chuyển cổ phiếu vào kho và trả tiền ngay sau phí. Lượt ghé các ngành, bản tin công khai và biến động riêng của từng mã cập nhật giá cuối vòng, tối đa 12% mỗi vòng trước điều chỉnh cổ tức cổ phiếu. Mỗi người đặt tối đa hai lệnh trước lần tung đầu tiên. Phí là 1% giá trị lệnh, làm tròn lên theo xu.
- **Danh mục cổ phiếu.** Theo dõi số cổ nắm giữ (gồm cổ ký quỹ), giá vốn bình quân có phí mua, giá hiện tại, lãi/lỗ tạm tính và tổng cổ tức tiền mặt hoặc cổ phiếu đã nhận theo mã. Các ván lưu cũ giữ vị thế hiện có và bắt đầu ghi nhận cổ tức từ lúc nâng cấp.
- **Ký quỹ.** Khi mua có thể vay tối đa một nửa giá trị cổ phiếu. Lãi 2% mỗi vòng được cộng vào dư nợ ký quỹ. Nếu tỷ lệ vốn tự có xuống dưới 35%, người chơi có thể bổ sung vốn hoặc chủ động bán. Khi tung xúc xắc, ngân hàng bán đủ số cổ phiếu đã cầm cố để khôi phục tỷ lệ, hoặc thu hết vị thế và xử lý khoản còn thiếu qua luồng nợ.

Bot dự trữ tiền dựa vào tiền thuê dự kiến và kỳ hạn trả nợ, chọn địa điểm mở công ty, cân nhắc hạn mức vay, giao dịch theo bản tin và giá công khai, rồi giảm vị thế hoặc bổ sung vốn khi thiếu ký quỹ. Bản lưu ghi lại cả chế độ và trạng thái tài chính.

## WebAssembly và bot

`engine/risk.c` tính tiền thuê kỳ vọng từ ba lần tung xúc xắc kế tiếp. Mô-đun dùng SIMD để tính tổng có trọng số cho 40 ô. Bot dùng kết quả để dự trữ tiền khi mua, trả giá và nâng cấp. Dự báo tính bước đi trực tiếp theo xúc xắc và thuế.

Bot chạy mạng chấm điểm `32 → 16 → 1` ngay trong mô-đun WebAssembly. Mạng dùng 545 tham số Float32 và SIMD để chấm một nhóm lựa chọn mua đất, đấu giá tài sản, xây hoặc chuộc đất trong một lần gọi. JavaScript chuẩn bị dữ liệu từ trạng thái công khai của ván. Game kiểm tra lại nước đi đã chọn, và bot dùng luật sẵn có cho các pha khác hoặc khi điểm giữa hai lựa chọn quá gần nhau.

Trọng số được huấn luyện ngoại tuyến bằng các ván tự chơi có hạt giống cố định và mô phỏng tối đa hai vòng tiếp theo cho mỗi lựa chọn. Cứ năm ván thì dành một ván cho tập kiểm tra. Chạy `npm run train:bot -- 1250` để sinh lại `engine/bot-weights.h` từ 1.000 ván huấn luyện và 250 ván kiểm tra, rồi dựng lại WebAssembly. Lệnh huấn luyện dùng bản `assets/risk.wasm` có sẵn.

Dựng lại bằng LLVM Clang hỗ trợ đích `wasm32` cùng LLD.

```sh
npm run build:wasm
npm test
```

Nếu đã cài các công cụ LLVM qua Rust, có thể dựng với Apple Clang bằng lệnh sau.

```sh
llvm_bin="$(dirname "$(rustc --print target-libdir)")/bin"
WASM_LLC="$llvm_bin/llc" WASM_LD="$llvm_bin/gcc-ld/wasm-ld" npm run build:wasm
```

`src/bot.js` định nghĩa `choose({ game, actions })`. Bot nhận bản sao trạng thái và danh sách nước đi hợp lệ. Nó có thể trả về nước đi trực tiếp hoặc một Promise. Bộ điều khiển xác thực lựa chọn trước khi áp dụng. Trả giá có giới hạn tiền mặt được khai báo trên nước đi hợp lệ. Khi tích hợp LLM, có thể thay phần chọn nước đi bằng một adapter cùng giao diện.

## Minh họa

Ba ảnh được tạo bằng công cụ ImageGen tích hợp. Bốn cấp nhà được hiển thị bằng cụm từ một đến bốn mô hình nhà phố. Khách sạn có hình riêng.

<details>
<summary>Prompt và tệp minh họa</summary>

**Thành phố** · `assets/pho-phuong-business.webp`

> Text-free square editorial hero artwork for the center of an original Vietnamese property-investment board game meant for adults. A sophisticated realistic architectural visualization of a luminous contemporary riverside Saigon-inspired business district at blue hour, viewed from a low aerial isometric angle. Small scaled intricate towers and warm ochre Vietnamese heritage shophouses side by side, rooftop terraces, glass offices, a narrow deep navy river with lights reflecting, foreground a simple illuminated bridge. Use a refined restrained palette of midnight ink navy #0e2130, deep blue slate, desaturated teal glass, delicate champagne-gold warm lights. Main buildings only in the bottom 62% of the frame and no buildings in the upper 36% where title will be added; fill the empty top with clean softly graded dark navy night sky, subtle fine blueprint city-grid lines only. Museum-quality architectural photography blended with modern 3D miniature city model, realistic shaded materials, professional finance and real estate editorial, polished adult premium, no cartoons. City silhouettes recede naturally to navy at the edges. Full bleed. NO text, NO logos, no numbers, no captions, no watermark, no border.

**Nhà** · `assets/house.webp`

> Create one single centered game inventory icon on a truly transparent background. Original isometric 3D tabletop token of a small traditional Vietnamese Hội An tube house, cheerful mint-green plaster, dark forest jade glazed pitched roof with cream ridgeline, one simple ochre timber storefront and a tiny orange lantern. Front entrance facing camera toward the left, top and right face visible. Thick simplified silhouette, very readable even at 20 pixels, subtle soft ambient shading, colorful premium ceramic toy, big clear shapes, nearly fills the square with small 7 percent padding on each side. Exact one building with one roof, no ground tile, no detached objects, no people, no text, no text-like details, no logo, no frame, no backdrop, no opaque background.

**Khách sạn** · `assets/hotel.webp`

> One centered inventory icon for an original Vietnamese tabletop property game on a genuinely transparent background. A luxurious but friendly tiny isometric 3D red and ivory Vietnamese boutique hotel, three visible floors with terracotta pagoda roof and central cream penthouse, dotted warm gold windows, two small red lanterns in entrance. Front entrance faces left and top and right wall visible. Warm boldly red palette (#c94536 and #ef8d55) that reads as a distinguished upgraded building at 20 px. Premium matte ceramic board game miniature, thick clear silhouette, simple architectural details, same soft shadows as a small Vietnamese townhouse toy. Frame tightly while keeping all edges visible, visually centered, one symmetrical building, no ground tile, no props outside building, no people, NO TEXT or numbers, no logos, no opaque background.

</details>
