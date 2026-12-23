import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import CartTable from './CartTable';
import { useCartStore } from '../../store/cart.store';

describe('CartTable', () => {
  afterEach(() => {
    useCartStore.getState().clearCart();
  });

  it('shows an empty-cart placeholder when there are no items', () => {
    render(<CartTable />);
    expect(screen.getByText(/scan a serial number to add items/i)).toBeInTheDocument();
  });

  it('groups units with the same product and price into one card and shows line total', () => {
    useCartStore.getState().addItem({
      serialNumber: 'SN-001',
      productId: 'p1',
      productName: 'TCL TV',
      brand: 'TCL',
      sellingPrice: 20000,
    });
    useCartStore.getState().addItem({
      serialNumber: 'SN-002',
      productId: 'p1',
      productName: 'TCL TV',
      brand: 'TCL',
      sellingPrice: 20000,
    });

    render(<CartTable />);
    expect(screen.getAllByTestId('cart-card-p1')).toHaveLength(1);
    expect(screen.getByText('2 ×')).toBeInTheDocument();
    expect(screen.getByText('₨ 40,000')).toBeInTheDocument();
    expect(screen.getByText('SN-001')).toBeInTheDocument();
    expect(screen.getByText('SN-002')).toBeInTheDocument();
  });

  it('prevents adding the same serial number twice', () => {
    useCartStore.getState().addItem({
      serialNumber: 'SN-001',
      productId: 'p1',
      productName: 'Test Phone',
      brand: 'TestBrand',
      sellingPrice: 15000,
    });
    useCartStore.getState().addItem({
      serialNumber: 'SN-001',
      productId: 'p1',
      productName: 'Test Phone',
      brand: 'TestBrand',
      sellingPrice: 15000,
    });

    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('collapses >3 serials behind "+N more" and expands on click', () => {
    for (let i = 1; i <= 5; i++) {
      useCartStore.getState().addItem({
        serialNumber: `SN-00${i}`,
        productId: 'p1',
        productName: 'Acer Chromebook R851T Touch 360 (4GB RAM / 32GB Storage)',
        brand: 'Acer',
        sellingPrice: 16000,
      });
    }

    render(<CartTable />);
    expect(screen.getByText('SN-001')).toBeInTheDocument();
    expect(screen.getByText('SN-003')).toBeInTheDocument();
    expect(screen.queryByText('SN-004')).not.toBeInTheDocument();

    const expandBtn = screen.getByRole('button', { name: /\+2 more/i });
    fireEvent.click(expandBtn);
    expect(screen.getByText('SN-004')).toBeInTheDocument();
    expect(screen.getByText('SN-005')).toBeInTheDocument();
  });

  it('removes a single serial chip without removing other units', () => {
    useCartStore.getState().addItem({
      serialNumber: 'SN-001',
      productId: 'p1',
      productName: 'Test Phone',
      brand: 'TestBrand',
      sellingPrice: 15000,
    });
    useCartStore.getState().addItem({
      serialNumber: 'SN-002',
      productId: 'p1',
      productName: 'Test Phone',
      brand: 'TestBrand',
      sellingPrice: 15000,
    });

    render(<CartTable />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove serial SN-001' }));
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(screen.queryByText('SN-001')).not.toBeInTheDocument();
    expect(screen.getByText('SN-002')).toBeInTheDocument();
  });
});
