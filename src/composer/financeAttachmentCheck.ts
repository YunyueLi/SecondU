const financeNames = /^(?:财务快照|账户快照|财务周报|交易记录 .+)\.json$/;

export function isFinanceContextAttachment(attachment: {
  name: string;
  mime: string;
  size: number;
}) {
  return (
    attachment.mime === 'application/json' &&
    financeNames.test(attachment.name) &&
    attachment.size <= 4 * 1024 * 1024
  );
}
