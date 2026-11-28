# Kế hoạch: hiện phụ đề dịch khi đang nói, dịch lại toàn lượt khi nói xong

**Trạng thái: đã triển khai luồng phụ đề và dịch cuối; đang thử nghiệm, chưa xác nhận độ trễ trên máy triển khai.** Mục tiêu là người nghe có thể đọc bản dịch ngay khi người kia vẫn đang nói. Lịch sử hội thoại chỉ giữ kết quả chính thức. Phạm vi lần này là chữ trên màn hình, không bao gồm phát âm thanh qua loa.

## Người dùng sẽ thấy gì?

Ví dụ trong phòng Việt → Anh, người nói ngập ngừng rồi bổ sung ý:

| Thời điểm | Vùng phụ đề tạm | Lịch sử hội thoại |
| --- | --- | --- |
| Đang nói “Tôi định đặt bàn…” | Hiện lời gốc ngay khi nhận dạng được; bên dưới hiện “I was planning to book a table…” ngay khi có bản dịch đầu tiên. | Chưa thêm tin. |
| Nói tiếp “…nhưng giờ tôi muốn hủy.” | Hai dòng cập nhật ngay tại chỗ. Bản dịch có thể sửa từ trước đó khi có thêm ngữ cảnh. | Chưa thêm tin. |
| Ngừng nói đủ lâu hoặc bấm dừng mic | Giữ phụ đề cuối và hiện “Đang hoàn tất bản dịch…”. | Chưa hiện tin trùng với phụ đề. |
| LLM dịch xong toàn lượt | Thu vùng tạm của đúng lượt đó. Nếu người dùng đã nói tiếp, phụ đề của lượt mới vẫn còn. | Hiện một tin gồm câu gốc đầy đủ và bản dịch cuối, ví dụ “I was going to book a table, but now I’d like to cancel.” |

Người dùng thấy một nhãn nhẹ như “Đang dịch” để biết chữ còn có thể đổi. Họ không cần bấm gửi hay thấy các đoạn âm thanh, các lần gọi dịch hoặc từng bản nháp dưới dạng tin nhắn.

## Vì sao cần sửa cả nhận dạng, dịch và giao diện?

Hiện [speech.py](backend/app/speech.py) đã tạo chữ gốc tạm. Theo [cấu hình mặc định](backend/app/config.py), hệ thống thử nhận dạng tạm khoảng mỗi 1 giây, chốt đoạn sau 1,4 giây im lặng hoặc khi đoạn đủ 8 giây; các ngưỡng thực tế có thể đã được quản trị viên đổi. [Nemotron](backend/app/nemotron.py) hiện chạy lại trên âm thanh của cả đoạn trong mỗi lần nhận dạng. Khi mô hình bận, cập nhật tạm có thể bị bỏ qua.

Hiện mỗi đoạn được chốt sẽ đi vào [luồng tạo tin](backend/app/main.py), và [dịch vụ dịch](backend/app/translation.py) đợi câu trả lời đầy đủ từ LLM. [Giao diện phòng](frontend/src/pages/RoomPage.jsx) chỉ hiện chữ gốc cho đoạn đang nói. Chỉ giảm ngưỡng im lặng sẽ tạo thêm tin ngắn mà vẫn không dịch khi người dùng nói liên tục.

## Những thay đổi đề xuất

1. **Phân biệt đoạn xử lý và lượt nói** — sửa [speech.py](backend/app/speech.py) và [main.py](backend/app/main.py). Mỗi lượt có một mã riêng. Chạm giới hạn xử lý, chẳng hạn 8 giây, thì giữ lại văn bản đã nhận dạng và tiếp tục cùng lượt; không tạo tin ngay. Giữ bộ đếm im lặng xuyên qua ranh giới này để không bỏ sót lúc người dùng vừa dứt lời. Khi ngừng đủ lâu hoặc bấm dừng mic, xử lý nốt phần âm thanh cuối, rồi ghép các đoạn theo thứ tự. Không ghép bản tạm và bản chốt của cùng một đoạn hai lần.
2. **Dịch nháp trong lúc nói** — bổ sung luồng dịch tạm bên cạnh [translation.py](backend/app/translation.py). Ngay khi có cụm đầu tiên đủ rõ và biết chiều dịch, gửi văn bản đang có đến LLM. Một đến ba từ có thể đủ để bắt đầu; không cắt âm thanh theo số từ và không bắt các ngôn ngữ như tiếng Nhật phải có khoảng trắng. Sau bản đầu, thử cập nhật mỗi 1–2 giây nếu lời gốc đã đổi. Mỗi lượt chỉ có tối đa một yêu cầu nháp đang chạy và một bản mới nhất đang chờ. Dịch theo ngữ cảnh đã nghe, không nối các bản dịch rời. Khi nguyên văn đã đổi mà bản dịch mới chưa về, giữ phần dịch gần nhất với nhãn “Đang dịch”.
3. **Luôn dịch lại toàn lượt để có kết quả chính thức** — điều chỉnh [services.py](backend/app/services.py) và [translation.py](backend/app/translation.py). Gửi **toàn bộ văn bản gốc đã chốt**, không gửi audio hay lấy bản dịch nháp làm đầu vào. Kể cả khi chữ gốc trùng với lần dịch nháp cuối, vẫn thực hiện một yêu cầu dịch chính thức mới. Dùng mã lượt để chống tạo tin trùng; ưu tiên tài nguyên cho dịch cuối. Có thể giữ trạng thái chờ trong cơ sở dữ liệu để phục hồi và thử lại, nhưng trên màn hình chỉ hiện một bản khi chuyển từ tạm sang chính thức. Không ghi các bản nháp vào lịch sử.
4. **Hiện đúng bản trên đúng thiết bị** — sửa [useRoom.js](frontend/src/useRoom.js), [RoomPage.jsx](frontend/src/pages/RoomPage.jsx), kiểu hiển thị và nhãn ngôn ngữ của phòng. Sự kiện phụ đề qua WebSocket mang mã lượt, người nói và số phiên bản. Hai máy cùng phòng xem được phụ đề; nếu hai bên nói đồng thời thì có hai vùng riêng. Kết quả nháp cũ về muộn không được ghi đè kết quả mới hoặc làm sống lại vùng đã đóng. Khi mất kết nối, xóa phụ đề cũ và đồng bộ lại tin chính thức từ máy chủ.
5. **Đo trước khi đổi mô hình** — trước tiên tận dụng chữ tạm đang có để kiểm chứng trên CPU và dịch vụ LLM thực tế. Nếu chậm từ micro đến chữ gốc, đánh giá nhận dạng tăng dần (mô hình chỉ xử lý âm thanh mới); cần kiểm chứng thư viện và phần cứng hỗ trợ. Nếu chữ gốc nhanh nhưng bản dịch đến chậm, đo thời gian phản hồi đầu tiên của LLM rồi mới quyết định có nhận kết quả dịch theo dòng hay không. Không mặc định cần đổi mô hình, mua GPU hoặc thay nhà cung cấp.

## Khó khăn và tình huống lỗi

| Tình huống | Ảnh hưởng và cách xử lý đề xuất |
| --- | --- |
| Ít ngữ cảnh, nói ngập ngừng hoặc có từ phủ định ở cuối | Bản đầu có thể sai nghĩa. Cho phép sửa cả dòng; bản cuối luôn dịch lại độc lập. Khoảng nghỉ tự nhiên quá dài vẫn có thể bị hiểu là hết lượt; thử với giọng thật trước khi đổi ngưỡng im lặng. |
| Phòng dùng chung mic chưa xác định được người nói | Hiện chữ gốc trước, chưa đoán chiều dịch. Nếu vẫn chưa rõ khi chốt, giữ thao tác chọn A/B hiện có rồi mới dịch chính thức. |
| CPU bận, LLM chậm, bị giới hạn tần suất hoặc chi phí tăng | Không tích hàng đợi nháp; giới hạn yêu cầu theo phòng và toàn máy chủ, dành chỗ cho dịch cuối. Nếu dịch nháp lỗi, vẫn hiện chữ gốc. Cho phép tắt riêng dịch nháp để quay về luồng dịch khi nói xong. |
| Lượt nói dài, vượt giới hạn đầu vào hoặc ngân sách dịch | Càng gửi lại cả lượt nhiều lần càng tốn chi phí. Đo số yêu cầu và lượng văn bản gửi. Đề xuất giới hạn phần ngữ cảnh của **bản nháp** cho lượt dài. Với **bản cuối**, xác định giới hạn được hỗ trợ trước khi bật; không âm thầm cắt mất lời. Nếu vượt giới hạn, báo rõ và giữ nguyên văn để xử lý lại. |
| Người dùng nói lượt mới khi lượt trước chưa dịch xong; hai máy nhận sự kiện khác thứ tự | Theo dõi theo mã lượt và phiên bản, không dùng một ô tạm chung cho toàn phòng. Tin cuối về muộn phải thay đúng lượt. |
| Rớt mạng hoặc dịch cuối thất bại | Không biến bản nháp thành bản chính thức. Với lượt đã chốt, giữ nguyên văn và hiển thị trạng thái lỗi có thể thử lại; với âm thanh chưa đến máy chủ thì báo phần cuối có thể bị thiếu. |

## Kiểm tra và điều kiện nghiệm thu

- Thử với một câu ngắn và một lượt nói liên tục 15–20 giây: bản dịch đầu phải hiện **trước khi dứt lượt dài**, cập nhật nhiều lần tại chỗ, không mất hoặc lặp từ ở ranh giới 8 giây. Câu cực ngắn có thể dứt trước khi LLM kịp trả nháp.
- Thử một câu đổi nghĩa ở cuối. Kiểm tra yêu cầu dịch chính thức nhận đủ nguyên văn, chạy độc lập với bản nháp và lịch sử chỉ có một tin sau khi tải lại trang.
- Thử dừng mic giữa câu, hai người nói đồng thời, phòng dùng chung mic, LLM trả kết quả muộn hoặc lỗi và mất mạng rồi kết nối lại. Bản nháp không được thay nhầm người, che tin lỗi hoặc xuất hiện lại sau bản cuối.
- Đo trên cùng thiết bị và cùng mẫu tiếng nói trước/sau: từ bắt đầu nói đến chữ gốc đầu tiên, đến **chữ dịch đầu tiên**, khoảng cách giữa các cập nhật, và từ dứt lời đến bản cuối. Ghi cả thời gian thông thường lẫn các lượt chậm (trung vị và P95), số lần gọi LLM và chi phí mỗi phút nói. Không cần ghi nội dung hội thoại vào log đo tốc độ.

**Đề xuất để quyết định:** duyệt thử nghiệm có thể bật/tắt, dùng bộ nhận dạng hiện tại trước. Lấy **khoảng 2 giây đến bản dịch đầu tiên** khi nói liên tục, một người nói, làm mục tiêu thử nghiệm chứ chưa phải cam kết. Chỉ bật mặc định sau khi xem số đo trên máy triển khai, chất lượng dịch cuối và chi phí. Nếu chưa đạt, số đo theo từng bước ở trên sẽ cho biết cần đầu tư vào nhận dạng hay dịch.
