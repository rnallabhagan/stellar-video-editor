import { GrowingFile } from '../growingFile';

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

describe('GrowingFile', () => {
  it('answers a read once its bytes are in, across parts', async () => {
    const file = new GrowingFile(6);
    file.push(bytes(0, 1));
    expect(await file.read(0, 2)).toEqual(bytes(0, 1));
    let answered: Uint8Array | null = null;
    const later = file.read(1, 5).then(b => (answered = b));
    file.push(bytes(2, 3));
    await Promise.resolve();
    expect(answered).toBeNull(); // byte 4 isn't in yet
    file.push(bytes(4, 5));
    expect(await later).toEqual(bytes(1, 2, 3, 4));
    expect(file.loaded).toBe(6);
  });

  it('reads from the whole Blob once finished', async () => {
    const file = new GrowingFile(4, 'video/mp4');
    file.push(bytes(9, 8));
    file.push(bytes(7, 6));
    const blob = file.finish();
    expect(blob.type).toBe('video/mp4');
    expect(await file.read(1, 10)).toEqual(bytes(8, 7, 6));
  });

  it('a failed download fails the reads waiting and the later ones', async () => {
    const file = new GrowingFile(4);
    file.push(bytes(1));
    const waiting = file.read(0, 4);
    file.fail(new Error('offline'));
    await expect(waiting).rejects.toThrow('offline');
    await expect(file.read(0, 1)).rejects.toThrow('offline');
  });

  it('a short download can’t finish', () => {
    const file = new GrowingFile(4);
    file.push(bytes(1, 2));
    expect(() => file.finish()).toThrow(/ended at 2 of 4/);
  });
});
