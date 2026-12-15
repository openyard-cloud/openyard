-- AutoClip Studio has grown since it was listed: series from a sheet, other formats, dubs, and a
-- v0.1.0 release. Its own site is now the link, the repository stays as the repo, and the card gets
-- the install command and a few more tags.
UPDATE projects SET
 url = 'https://autoclip-connect.thihodev.workers.dev',
 tags = '["video","ai","creators","claude","shorts","self-hosted"]',
 description = '{"en":"Turn a topic, a website or a repo into a finished short video: Claude writes, voices and animates it, and you review it frame by frame. Make a whole series from a sheet, get every format (9:16, 16:9, 1:1) and dub it into other languages. Runs on your computer with your own Claude account.","vi":"Biến một chủ đề, một trang web hay một repo thành video ngắn hoàn chỉnh: Claude viết kịch bản, lồng tiếng và dựng chuyển động, bạn duyệt từng khung hình. Làm cả series từ một bảng tính, xuất đủ khổ (9:16, 16:9, 1:1) và lồng tiếng sang ngôn ngữ khác. Chạy trên máy của bạn, dùng tài khoản Claude của chính bạn."}',
 install = '[{"label":{"en":"macOS, Linux or Windows","vi":"macOS, Linux hoặc Windows"},"cmd":"git clone https://github.com/openyard-cloud/autoclip-studio.git && cd autoclip-studio && ./start.sh","note":{"en":"Needs Python 3.11+. On Windows run start.cmd. Then connect Claude in Connections.","vi":"Cần Python 3.11+. Trên Windows chạy start.cmd. Sau đó kết nối Claude trong mục Kết nối."}}]',
 updated_at = 1797321600000
WHERE slug = 'autoclip-studio';
