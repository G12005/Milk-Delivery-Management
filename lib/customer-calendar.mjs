const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function getMonthDateRange(month) {
    const match = MONTH_PATTERN.exec(month || '');
    if (!match || Number(match[1]) < 1000) return null;

    const year = Number(match[1]);
    const monthNumber = Number(match[2]);
    const lastDay = new Date(year, monthNumber, 0).getDate();

    return {
        startDate: `${month}-01`,
        endDate: `${month}-${String(lastDay).padStart(2, '0')}`,
    };
}
