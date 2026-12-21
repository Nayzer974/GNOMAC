// The accent of a cover, for the Dynamic Island: `coverAccent(uri)` resolves to [r, g, b] (0..1), or to null when the
// cover is grey or cannot be read. The picture is decoded small and off the main loop (async), once per cover.
// The colour itself is chosen by lib/coverColor.js.

import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';

import {pickAccent} from './coverColor.js';

const SIDE = 24;
const known = new Map();   // uri -> Promise<[r, g, b] | null>

export function coverAccent(uri) {
    if (!uri)
        return Promise.resolve(null);
    if (!known.has(uri)) {
        // (a few covers per session: the table is bounded by the listening, but kept short all the same)
        if (known.size > 40)
            known.delete(known.keys().next().value);
        known.set(uri, new Promise(resolve => {
            try {
                Gio.File.new_for_uri(uri).read_async(0, null, (file, res) => {
                    try {
                        const stream = file.read_finish(res);
                        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, SIDE, SIDE, true, null, (_s, done) => {
                            try {
                                const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(done);
                                resolve(pickAccent(pixbuf.get_pixels(), pixbuf.get_width(), pixbuf.get_height(),
                                    pixbuf.get_n_channels(), pixbuf.get_rowstride()));
                            } catch {
                                resolve(null);
                            }
                            stream.close_async(0, null, null);
                        });
                    } catch {
                        resolve(null);
                    }
                });
            } catch {
                resolve(null);
            }
        }));
    }
    return known.get(uri);
}
