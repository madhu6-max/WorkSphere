import { useCallback, useState } from 'react';

/**
 * Reusable open/close state hook for modals, drawers, and dropdown menus.
 * @param {boolean} initialOpen
 */
export function useDisclosure(initialOpen = false) {
  const [isOpen, setIsOpen] = useState(initialOpen);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((prev) => !prev), []);

  return { isOpen, open, close, toggle };
}
