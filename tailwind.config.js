/** @type {import('tailwindcss').Config} */
// Giao diện sáng, tông Thổ (mệnh chủ tiệm): nền trắng ngà ánh vàng, xám ấm ngả nâu đất, màu chính vàng đất (ochre),
// đỏ logo (Hỏa sinh Thổ) cho cảnh báo. Tránh xanh lá (Mộc khắc Thổ).
// Đổi tận gốc thang màu slate / brand nên mọi trang dùng slate-* / brand-* đổi theo, không phải sửa từng trang.
module.exports = {
  content: ['./views/**/*.ejs', './public/js/**/*.js'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        // Nền trang (chế độ sáng): trắng ngà ánh vàng — tên "paper" giữ lại cho các trang đang dùng bg-paper
        paper: '#fbf8f1',
        // Xám ấm ngả nâu đất thay cho slate xanh dương mặc định
        slate: {
          50: '#faf8f4', 100: '#f4f0e8', 200: '#e8e1d5', 300: '#d6ccbc', 400: '#aca190', 500: '#776d60',
          600: '#62594b', 700: '#4b4338', 800: '#342e26', 900: '#241f1a', 950: '#181410',
        },
        // Vàng đất (ochre)
        brand: {
          50: '#fdf7ec', 100: '#faeacb', 200: '#f4d393', 300: '#ebb65a', 400: '#de9a33',
          500: '#c47f1e', 600: '#a56614', 700: '#864f12', 800: '#6d4015', 900: '#5a3515', 950: '#331c08',
        },
        // Đỏ logo cho nút xóa / cảnh báo
        red: {
          50: '#fdf3f2', 100: '#fbe4e2', 200: '#f7cdc9', 300: '#efa8a1', 400: '#e37a70', 500: '#d4534a',
          600: '#c0322b', 700: '#a02822', 800: '#842521', 900: '#6e2421', 950: '#3c0f0d',
        },
      },
      borderRadius: {
        // Bo góc theo cấp, góc gần vuông cho chất kỹ thuật: ô nhập / nút (md) < thẻ, bảng (xl) < hộp thoại (2xl)
        md: '4px', lg: '5px', xl: '6px', '2xl': '10px',
      },
    },
  },
  plugins: [],
};
