export const DISTRICTS = {
  old: { name: 'Phố cổ', color: '#bb8b6d', ink: '#6b412b' },
  river: { name: 'Ven sông', color: '#60aab6', ink: '#245a66' },
  market: { name: 'Chợ phố', color: '#d5a74c', ink: '#69460e' },
  garden: { name: 'Phố xanh', color: '#7da682', ink: '#365b41' },
  coastal: { name: 'Ven biển', color: '#a695c9', ink: '#59457f' },
  craft: { name: 'Làng nghề', color: '#d28c62', ink: '#83421f' },
  center: { name: 'Trung tâm', color: '#c88196', ink: '#813f53' },
  modern: { name: 'Đô thị mới', color: '#7389bb', ink: '#314972' },
};

const property = (name, short, district, price, rent, build) => ({
  name, short, type: 'property', district, price, rent, build,
  rents: [rent, rent * 5, rent * 15, rent * 35, rent * 49, rent * 63],
});
const station = (name, short) => ({ name, short, type: 'station', price: 200, rent: 25, icon: 'train' });
const utility = (name, short) => ({ name, short, type: 'utility', price: 150, icon: 'utility' });
const special = (name, type, icon, amount) => ({ name, type, icon, amount });

export const BOARD = [
  special('Xuất phát', 'start', 'flag'),
  property('Hàng Mã', 'Hàng Mã', 'old', 80, 4, 50),
  property('Hàng Đào', 'Hàng Đào', 'old', 100, 6, 50),
  special('Quỹ phố', 'fund', 'gift'),
  property('Đồng Xuân', 'Đồng Xuân', 'old', 120, 8, 50),
  station('Ga Hà Nội', 'Hà Nội'),
  special('Thuế thu nhập', 'tax', 'receipt', 200),
  property('Bến Bạch Đằng', 'Bạch Đằng', 'river', 140, 10, 75),
  special('Cơ hội', 'chance', 'sparkle'),
  property('Bến Ninh Kiều', 'Ninh Kiều', 'river', 140, 10, 75),
  special('Thăm tù', 'jail', 'lock'),
  property('Bến Nhà Rồng', 'Nhà Rồng', 'river', 160, 12, 75),
  property('Chợ Hàn', 'Chợ Hàn', 'market', 160, 12, 100),
  utility('Cấp nước thành phố', 'Cấp nước'),
  property('Chợ Hội An', 'Hội An', 'market', 180, 14, 100),
  station('Ga Hải Phòng', 'Hải Phòng'),
  special('Quỹ phố', 'fund', 'gift'),
  property('Chợ Bến Thành', 'Bến Thành', 'market', 200, 16, 100),
  property('Hồ Gươm', 'Hồ Gươm', 'garden', 220, 18, 125),
  property('Hồ Tây', 'Hồ Tây', 'garden', 220, 18, 125),
  special('Công viên', 'park', 'tree'),
  property('Đồi Đà Lạt', 'Đà Lạt', 'garden', 240, 20, 125),
  special('Cơ hội', 'chance', 'sparkle'),
  property('Mỹ Khê', 'Mỹ Khê', 'coastal', 260, 22, 150),
  property('Nha Trang', 'Nha Trang', 'coastal', 260, 22, 150),
  station('Ga Đà Nẵng', 'Đà Nẵng'),
  property('Phú Quốc', 'Phú Quốc', 'coastal', 280, 24, 150),
  property('Gốm Bát Tràng', 'Bát Tràng', 'craft', 230, 20, 125),
  utility('Điện lực thành phố', 'Điện lực'),
  property('Lụa Vạn Phúc', 'Vạn Phúc', 'craft', 250, 22, 125),
  special('Vào tù', 'goJail', 'siren'),
  property('Nguyễn Huệ', 'Nguyễn Huệ', 'center', 300, 26, 175),
  property('Tràng Tiền', 'Tràng Tiền', 'center', 320, 28, 175),
  special('Quỹ phố', 'fund', 'gift'),
  property('Đồng Khởi', 'Đồng Khởi', 'center', 350, 32, 175),
  station('Ga Sài Gòn', 'Sài Gòn'),
  special('Cơ hội', 'chance', 'sparkle'),
  property('Thảo Điền', 'Thảo Điền', 'modern', 360, 36, 200),
  special('Thuế tài sản', 'tax', 'receipt', 100),
  property('Phú Mỹ Hưng', 'Phú Mỹ Hưng', 'modern', 400, 44, 200),
];

export const JAIL = 10;
export const GO_BONUS = 200;
export const BAIL = 50;
export const MAX_LEVEL = 5;
export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;
export const FIRST_BID = 10;
export const LEVEL_LABELS = ['Đất trống', 'Nhà cấp 1', 'Nhà cấp 2', 'Nhà cấp 3', 'Nhà cấp 4', 'Khách sạn'];

export const PEOPLE = [
  { name: 'Bạn', initials: 'B', color: '#b8dacd', style: 'Nhà đầu tư' },
  { name: 'Minh Anh', initials: 'MA', color: '#c9c8e8', style: 'Phát triển công trình', reserve: 115, buildBias: 1.25 },
  { name: 'Gia Bảo', initials: 'GB', color: '#b2ddd7', style: 'Dự trữ vốn', reserve: 230, buildBias: 0.95 },
  { name: 'Thảo Linh', initials: 'TL', color: '#ebc1cb', style: 'Gom bộ tài sản', reserve: 150, buildBias: 1.1 },
  { name: 'Hoàng Nam', initials: 'HN', color: '#eed5a5', style: 'Ưu tiên thâu tóm', reserve: 65, buildBias: 1.2 },
  { name: 'Khánh Vy', initials: 'KV', color: '#b9d4e7', style: 'Đầu tư hạ tầng', reserve: 105, buildBias: 1 },
  { name: 'Đức Huy', initials: 'ĐH', color: '#edc0ac', style: 'Đầu tư linh hoạt', reserve: 135, buildBias: 1.1 },
  { name: 'Mai Phương', initials: 'MP', color: '#cedfba', style: 'Tích lũy dài hạn', reserve: 180, buildBias: 1.15 },
  { name: 'Tuấn Kiệt', initials: 'TK', color: '#c2d0ee', style: 'Tối ưu dòng tiền', reserve: 95, buildBias: 1.3 },
];

export const DECKS = {
  chance: [
    { text: 'Trở lại Xuất phát để nhận lương', destination: 0 },
    { text: 'Dự họp tại Nguyễn Huệ', destination: 31 },
    { text: 'Khảo sát Phú Mỹ Hưng', destination: 39 },
    { text: 'Đi tới Ga Hà Nội', destination: 5 },
    { text: 'Đi ga kế tiếp theo vé đặc biệt', nearest: 'station' },
    { text: 'Đón chuyến tàu kế tiếp', nearest: 'station' },
    { text: 'Kiểm tra tiện ích gần nhất', nearest: 'utility' },
    { text: 'Quay lại ba ô để làm thủ tục', back: 3 },
    { text: 'Đến làm việc tại đồn', jail: true },
    { text: 'Nhận giấy miễn nộp phí ra tù', release: true },
    { text: 'Nhận lợi tức đầu tư', amount: 50 },
    { text: 'Thu tiền từ hợp đồng tư vấn', amount: 150 },
    { text: 'Nộp phí hành chính', amount: -15 },
    { text: 'Đóng góp cho các đối tác', each: -50 },
    { text: 'Bảo trì cơ sở thương mại', repair: [25, 100] },
    { text: 'Nhận tiền ký quỹ đã hoàn tất', amount: 100 },
  ],
  fund: [
    { text: 'Về Xuất phát để nhận lương', destination: 0 },
    { text: 'Ngân hàng sửa sai giao dịch', amount: 200 },
    { text: 'Thanh toán phí khám sức khỏe', amount: -50 },
    { text: 'Nhận cổ tức từ quỹ đầu tư', amount: 50 },
    { text: 'Nhận giấy miễn nộp phí ra tù', release: true },
    { text: 'Đến làm việc tại đồn', jail: true },
    { text: 'Nhận thưởng dự án cộng đồng', amount: 100 },
    { text: 'Nhận hoàn thuế', amount: 20 },
    { text: 'Các đối tác gửi quà kỷ niệm', each: 10 },
    { text: 'Nhận khoản bảo hiểm đáo hạn', amount: 100 },
    { text: 'Thanh toán chi phí điều trị', amount: -100 },
    { text: 'Nộp học phí khóa quản lý', amount: -50 },
    { text: 'Được hoàn phí dịch vụ', amount: 25 },
    { text: 'Đóng phí bảo trì khu phố', repair: [40, 115] },
    { text: 'Đoạt giải thiết kế thương hiệu', amount: 10 },
    { text: 'Nhận khoản thừa kế', amount: 100 },
  ],
};

// The original board's tile order, mapped to the corresponding addresses on this board.
export const LEGACY_TILES = [0, 1, 8, 2, 4, 5, 7, 10, 9, 11, 3, 12, 14, 17, 20, 18, 19, 6, 21, 25, 23, 30, 24, 22, 26, 31, 32, 34];
