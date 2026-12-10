-- beckon's repository went private on 2026-12-10: it is no longer an open-source listing. It now
-- has its own site, which is also where the install command lives, and the install needs a GitHub
-- account that can see the repository. The wording follows beckon's new positioning.
UPDATE projects SET
 type = 'app',
 url = 'https://beckon.openyard.cloud',
 repo = NULL,
 license = NULL,
 tagline = '{"en":"A team of agents that does real work on your team''s own machine, safe by default","vi":"Đội agent làm việc thật trên máy thật của team, an toàn ngay từ mặc định"}',
 description = '{"en":"Give work in Slack or Telegram the way you would to a person. Claude Code agents do it on your Mac, where the iOS simulator, the Android emulator, a signed-in browser and your tools are, not in a cloud sandbox. A lead agent plans and hands tasks to members (a developer, a designer, QA), then reports back. Deploys, pushes to main, merges, migrations and releases always wait for a person to press Allow. Passwords and one-time codes go from your phone to the machine with a passkey, so Claude never sees them, and the end-to-end encrypted remote view lets you follow and steer the work from your phone.","vi":"Giao việc trong Slack hoặc Telegram như giao cho người. Các agent Claude Code làm trên máy Mac của team, nơi có simulator iOS, emulator Android, trình duyệt đã đăng nhập và công cụ thật, không phải sandbox trên cloud. Một agent trưởng lên kế hoạch, chia việc cho các thành viên (dev, designer, QA) rồi báo lại. Deploy, push lên main, merge, migration và phát hành luôn chờ người bấm Allow. Mật khẩu và mã OTP đi từ điện thoại vào máy bằng passkey nên Claude không bao giờ thấy, và trang xem từ xa mã hoá hai đầu cho bạn theo dõi, điều khiển công việc từ điện thoại."}',
 install = '[{"label":{"en":"macOS or Linux","vi":"macOS hoặc Linux"},"cmd":"curl -fsSL https://beckon.openyard.cloud/install.sh | sh","note":{"en":"The repository is private: sign in first with a GitHub account that has access (gh auth login). Needs Claude Code logged in.","vi":"Repo là private: đăng nhập trước bằng tài khoản GitHub có quyền truy cập (gh auth login). Cần Claude Code đã đăng nhập."}}]',
 updated_at = 1796880000000
WHERE slug = 'beckon';
