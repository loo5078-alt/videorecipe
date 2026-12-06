// 낭독용 숫자 변환: 원고의 숫자를 한글 읽기로 바꿉니다. (자막은 원래 숫자 그대로 둡니다)
//   1944년 → 천구백사십사 년, 15만 명 → 십오만 명, 2.3% → 이 점 삼 퍼센트, 33명 → 서른세 명
const DIGIT = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL = ['', '십', '백', '천'];
const BIG = ['', '만', '억', '조', '경'];

// 한자어 수 (정수)
function sino(n) {
  n = Math.floor(Math.abs(n));
  if (n === 0) return '영';
  let out = '', g = 0;
  while (n > 0) {
    const chunk = n % 10000;
    if (chunk) {
      let s = '';
      const ds = String(chunk).padStart(4, '0').split('').map(Number);
      ds.forEach((d, i) => {
        const pos = 3 - i;
        if (!d) return;
        s += (d === 1 && pos > 0 ? '' : DIGIT[d]) + SMALL[pos];
      });
      // "일만"은 "만"으로 읽습니다
      if (g === 1 && chunk === 1) s = '';
      out = s + BIG[g] + out;
    }
    n = Math.floor(n / 10000); g++;
  }
  return out;
}

// 고유어 수 (1~99): 서른세, 스물한 ...
const N_ONES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
const N_TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
function native(n) {
  if (n === 20) return '스무';
  return N_TENS[Math.floor(n / 10)] + N_ONES[n % 10];
}

// 고유어로 읽는 단위 (100 미만일 때)
const NATIVE_UNITS = ['명', '개', '살', '마리', '척', '대', '권', '잔', '곳', '사람', '가지', '시간', '달', '번째', '번', '채', '그루', '송이', '켤레', '벌', '병'];

function decimal(str) {
  const [i, f] = str.split('.');
  const head = sino(Number(i));
  if (!f) return head;
  return head + ' 점 ' + f.split('').map(d => (d === '0' ? '영' : DIGIT[+d])).join('');
}

function toReading(text) {
  if (!text) return text;
  let s = String(text);
  // 범위 기호: 4~6장 → 4에서 6장
  s = s.replace(/(\d)\s*[~∼]\s*(\d)/g, '$1에서 $2');
  // 퍼센트
  s = s.replace(/(\d[\d,]*(?:\.\d+)?)\s*%/g, (_, n) => decimal(n.replace(/,/g, '')) + ' 퍼센트');
  // 숫자 + 만/억/조 (15만, 3.5억)
  s = s.replace(/(\d[\d,]*(?:\.\d+)?)\s*(만|억|조)/g, (_, n, u) => {
    const v = n.replace(/,/g, '');
    if (v.includes('.')) return decimal(v) + u;
    return (v === '1' ? (u === '만' ? '' : '일') : sino(Number(v))) + u;
  });
  // 고유어 단위 (100 미만)
  const unitRe = new RegExp(`(\\d[\\d,]*)\\s*(${NATIVE_UNITS.join('|')})`, 'g');
  s = s.replace(unitRe, (m, n, u) => {
    const v = Number(n.replace(/,/g, ''));
    return (v >= 1 && v < 100 ? native(v) : sino(v)) + ' ' + u;
  });
  // 달 이름: 6월 → 유월, 10월 → 시월
  s = s.replace(/(^|[^\d])(\d{1,2})\s*월/g, (m, pre, n) => pre + ({ 6: '유', 10: '시' }[+n] || sino(+n)) + '월');
  // 길이·무게 단위
  s = s.replace(/(\d)\s*(km|㎞)(?![a-zA-Z])/g, '$1킬로미터').replace(/(\d)\s*cm(?![a-zA-Z])/g, '$1센티미터')
    .replace(/(\d)\s*mm(?![a-zA-Z])/g, '$1밀리미터').replace(/(\d)\s*m(?![a-zA-Z²])/g, '$1미터')
    .replace(/(\d)\s*kg(?![a-zA-Z])/g, '$1킬로그램').replace(/(\d)\s*t(?![a-zA-Z])/g, '$1톤');
  // 나머지 숫자 (쉼표·소수점 포함)
  s = s.replace(/\d[\d,]*(?:\.\d+)?/g, m => {
    const v = m.replace(/,/g, '');
    return v.includes('.') ? decimal(v) : sino(Number(v));
  });
  return s.replace(/[ \t]{2,}/g, ' ');
}

module.exports = { toReading, sino, native };
