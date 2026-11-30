const designIds = { '1x1': '3005', '1x2': '3004', '1x3': '3622', '1x4': '3010', '1x6': '3009', '1x8': '3008', '1x10': '6111', '1x12': '6112', '2x2': '3003', '2x3': '3002', '2x4': '3001', '2x6': '2456', '2x8': '3007', '2x10': '3006', '2x12': '2445' };
const colorIds = { '#f4f4f4': '1', '#05131d': '26', '#c91a09': '21', '#0055bf': '23', '#f2cd37': '24', '#237841': '28', '#184632': '141', '#fe8a18': '106', '#0a3463': '140', '#720e0f': '154', '#a0a5a9': '194', '#6c6e68': '199', '#e4cd9e': '2', '#582a12': '192', '#607d62': '151', '#bbd800': '119' };
const ldrawParts = { '1x1': '3005', '1x2': '3004', '1x3': '3622', '1x4': '3010', '1x6': '3009', '1x8': '3008', '1x10': '6111', '1x12': '6112', '2x2': '3003', '2x3': '3002', '2x4': '3001', '2x6': '2456', '2x8': '3007', '2x10': '3006' };

export const elementIdFor = (type, color) => designIds[type] && colorIds[color] ? `${designIds[type]}${colorIds[color]}` : '';

export function partsByLevel(bricks) {
  return bricks.reduce((levels, brick) => {
    const level = levels[brick.layer] ||= new Map(), key = `${brick.type}|${brick.color}|${brick.elementId || ''}`;
    const item = level.get(key) || { type: brick.type, designId: designIds[brick.type] || '', color: brick.color, elementId: brick.elementId || elementIdFor(brick.type, brick.color), quantity: 0 };
    item.quantity++; level.set(key, item); return levels;
  }, []).map(level => [...(level || new Map()).values()]);
}

export function downloadCsv(name, headers, rows, plain = false) {
  const value = [headers, ...rows].map(row => row.map(value => plain ? String(value ?? '') : `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([value], { type: 'text/csv' })); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

export function downloadLdr({ bricks, width, height }) {
  const color = value => /^#[\da-f]{6}$/i.test(value) ? `0x2${value.slice(1).toUpperCase()}` : '16';
  const reference = (brick, type = brick.type) => {
    const [short, long] = type.split('x').map(Number), rotated = brick.width === short && brick.height === long;
    const x = (brick.column + brick.width / 2 - width / 2) * 20, y = -(brick.layer * 24 + 12), z = (brick.row + brick.height / 2 - height / 2) * 20;
    const matrix = rotated ? '0 0 1 0 1 0 -1 0 0' : '1 0 0 0 1 0 0 0 1';
    return `1 ${color(brick.color)} ${x} ${y} ${z} ${matrix} ${(ldrawParts[type] || ldrawParts['1x1'])}.dat`;
  };
  const lines = bricks.flatMap(brick => {
    if (brick.type !== '2x12') return reference(brick, brick.type === 'Missing 1x1' ? '1x1' : brick.type);
    return brick.width > brick.height
      ? [reference({ ...brick, width: 6 }, '2x6'), reference({ ...brick, column: brick.column + 6, width: 6 }, '2x6')]
      : [reference({ ...brick, height: 6 }, '2x6'), reference({ ...brick, row: brick.row + 6, height: 6 }, '2x6')];
  });
  const value = ['0 Topo Bricks model', '0 Name: topo-bricks.ldr', '0 Author: Topo Bricks', '0 BFC CERTIFY CCW', ...lines].join('\n');
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([value], { type: 'text/plain' })); link.download = 'topo-bricks.ldr'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0);
}
