'use client';

import { useEffect, useMemo, useState } from 'react';
import Modal from './Modal';
import { IconChevronLeft, IconChevronRight } from './Icons';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EMPTY_DELIVERIES = [];

function formatLocalDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatDateLabel(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(undefined, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
}

function formatQuantity(quantity) {
    const parsed = Number(quantity);
    return Number.isFinite(parsed) ? String(parsed) : String(quantity ?? 0);
}

export default function CustomerDeliveryCalendar({ customer, isOpen, onClose }) {
    const [visibleMonth, setVisibleMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [selectedDate, setSelectedDate] = useState('');
    const [calendarResponse, setCalendarResponse] = useState({
        key: '',
        deliveries: [],
        error: '',
    });

    const year = visibleMonth.getFullYear();
    const monthIndex = visibleMonth.getMonth();
    const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const monthTitle = visibleMonth.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
    });
    const requestKey = customer?.id ? `${customer.id}:${monthKey}` : '';

    useEffect(() => {
        if (!isOpen || !customer?.id) return undefined;

        const controller = new AbortController();
        const params = new URLSearchParams({
            customer_id: customer.id,
            month: monthKey,
        });

        fetch(`/api/customer-calendar?${params.toString()}`, {
            signal: controller.signal,
            cache: 'no-store',
        })
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Unable to load delivery history');
                return data;
            })
            .then(data => setCalendarResponse({
                key: requestKey,
                deliveries: Array.isArray(data.deliveries) ? data.deliveries : [],
                error: '',
            }))
            .catch(fetchError => {
                if (fetchError.name !== 'AbortError') {
                    setCalendarResponse({
                        key: requestKey,
                        deliveries: [],
                        error: fetchError.message,
                    });
                }
            });

        return () => controller.abort();
    }, [isOpen, customer?.id, monthKey, requestKey]);

    const currentResponse = calendarResponse.key === requestKey ? calendarResponse : null;
    const deliveries = currentResponse?.deliveries || EMPTY_DELIVERIES;
    const loading = Boolean(isOpen && requestKey && !currentResponse);
    const error = currentResponse?.error || '';

    const deliveriesByDate = useMemo(() => {
        const grouped = new Map();
        deliveries.forEach(delivery => {
            const current = grouped.get(delivery.delivery_date) || [];
            current.push(delivery);
            grouped.set(delivery.delivery_date, current);
        });
        return grouped;
    }, [deliveries]);

    const selectedDeliveries = selectedDate
        ? deliveriesByDate.get(selectedDate) || []
        : [];
    const firstWeekday = new Date(year, monthIndex, 1).getDay();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const today = formatLocalDate(new Date());

    const moveMonth = direction => {
        setVisibleMonth(current => new Date(
            current.getFullYear(),
            current.getMonth() + direction,
            1
        ));
        setSelectedDate('');
    };

    const handleClose = () => {
        const now = new Date();
        setVisibleMonth(new Date(now.getFullYear(), now.getMonth(), 1));
        setSelectedDate(formatLocalDate(now));
        onClose();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            title={customer ? `${customer.name} — Delivery Calendar` : 'Delivery Calendar'}
            className="customer-calendar-modal"
            closeOnEscape
        >
            <div className="customer-calendar">
                <div className="customer-calendar-navigation">
                    <button
                        type="button"
                        className="btn-icon"
                        onClick={() => moveMonth(-1)}
                        aria-label="Previous month"
                    >
                        <IconChevronLeft size={18} />
                    </button>
                    <h4 aria-live="polite">{monthTitle}</h4>
                    <button
                        type="button"
                        className="btn-icon"
                        onClick={() => moveMonth(1)}
                        aria-label="Next month"
                    >
                        <IconChevronRight size={18} />
                    </button>
                </div>

                {loading && <p className="customer-calendar-message" role="status">Loading delivery history…</p>}
                {error && <p className="customer-calendar-error" role="alert">{error}</p>}

                <div className="customer-calendar-grid" aria-label={monthTitle}>
                    {WEEKDAYS.map(day => (
                        <div className="customer-calendar-weekday" key={day}>{day}</div>
                    ))}
                    {Array.from({ length: firstWeekday }, (_, index) => (
                        <div className="customer-calendar-day customer-calendar-day-empty" key={`empty-${index}`} />
                    ))}
                    {Array.from({ length: daysInMonth }, (_, index) => {
                        const day = index + 1;
                        const date = `${monthKey}-${String(day).padStart(2, '0')}`;
                        const dayDeliveries = deliveriesByDate.get(date) || [];
                        const isSelected = selectedDate === date;

                        return (
                            <button
                                type="button"
                                className={`customer-calendar-day${isSelected ? ' is-selected' : ''}${date === today ? ' is-today' : ''}`}
                                key={date}
                                aria-label={`${formatDateLabel(date)}${dayDeliveries.length ? `, ${dayDeliveries.length} recorded deliveries` : ', no recorded deliveries'}`}
                                aria-pressed={isSelected}
                                onClick={() => setSelectedDate(date)}
                            >
                                <span className="customer-calendar-day-number">{day}</span>
                                {dayDeliveries.slice(0, 2).map(delivery => (
                                    <span className="customer-calendar-entry" key={delivery.id}>
                                        <span>{delivery.product_name}</span>
                                        <strong>{formatQuantity(delivery.quantity)} {delivery.unit}</strong>
                                    </span>
                                ))}
                                {dayDeliveries.length > 2 && (
                                    <span className="customer-calendar-more">+{dayDeliveries.length - 2} more</span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {selectedDate && (
                    <section className="customer-calendar-details" aria-live="polite">
                        <h4>{formatDateLabel(selectedDate)}</h4>
                        {selectedDeliveries.length === 0 ? (
                            <p>No recorded deliveries for this date.</p>
                        ) : (
                            <ul>
                                {selectedDeliveries.map(delivery => (
                                    <li key={delivery.id}>
                                        <span>{delivery.product_name}</span>
                                        <strong>{formatQuantity(delivery.quantity)} {delivery.unit}</strong>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}
            </div>
        </Modal>
    );
}
