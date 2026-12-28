import { describe, expect, it } from 'vitest';

import { isEditableTarget } from './is-editable-target';

describe('isEditableTarget', () => {
  it.each(['input', 'textarea', 'select'])('считает %s полем ввода', (tag) => {
    expect(isEditableTarget(document.createElement(tag))).toBe(true);
  });

  it('считает contenteditable полем ввода', () => {
    const element = document.createElement('div');
    Object.defineProperty(element, 'isContentEditable', { value: true });

    expect(isEditableTarget(element)).toBe(true);
  });

  it('не считает обычный элемент и отсутствие цели полем ввода', () => {
    expect(isEditableTarget(document.createElement('div'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
