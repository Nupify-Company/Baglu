export interface MessageItem {
  productName: string;
  options: { groupName: string; value: string }[];
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

export const formatBrl = (cents: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\u00a0/g, ' ');

/** The text the shopper sends to the store on WhatsApp (V08 opens the chat). */
export function buildWhatsappMessage(order: {
  storeName: string;
  number: number;
  customerName: string;
  items: MessageItem[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponCode: string | null;
  notes: string | null;
}): string {
  const lines = [
    `Olá, ${order.storeName}! Fiz o pedido #${order.number} pelo site.`,
    '',
    ...order.items.map((item) => {
      const options = item.options
        .map((option) => `${option.groupName}: ${option.value}`)
        .join(', ');
      return `${item.quantity}x ${item.productName}${options ? ` (${options})` : ''} - ${formatBrl(item.totalCents)}`;
    }),
    '',
  ];
  if (order.discountCents > 0) {
    lines.push(`Subtotal: ${formatBrl(order.subtotalCents)}`);
    lines.push(
      `Desconto${order.couponCode ? ` (${order.couponCode})` : ''}: -${formatBrl(order.discountCents)}`,
    );
  }
  lines.push(`Total: ${formatBrl(order.totalCents)}`);
  if (order.notes) lines.push('', `Observação: ${order.notes}`);
  lines.push('', `Nome: ${order.customerName}`);
  return lines.join('\n');
}

export const whatsappLink = (number: string, message: string): string =>
  `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
