'use client';
import { useEffect, useId } from 'react';
import { IconX } from './Icons';

export default function Modal({ isOpen, onClose, title, children, className = '', closeOnEscape = false }) {
    const titleId = useId();

    useEffect(() => {
        if (!isOpen || !closeOnEscape) return undefined;

        const handleKeyDown = event => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, closeOnEscape, onClose]);

    if (!isOpen) return null;

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div
                className={`modal ${className}`.trim()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="modal-header">
                    <h3 id={titleId}>{title}</h3>
                    <button className="modal-close" onClick={onClose} aria-label="Close">
                        <IconX size={18} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}
