package android.print

import android.os.CancellationSignal
import android.os.ParcelFileDescriptor

/**
 * For BookPrintTest only: lays a print document out on a given paper and writes it straight to a file, with no print
 * screen between. It sits in this package because the two result callbacks can only be made from inside it.
 */
object Straight {
    fun write(page: PrintDocumentAdapter, paper: PrintAttributes, to: ParcelFileDescriptor, done: (String?) -> Unit) {
        page.onLayout(null, paper, CancellationSignal(), object : PrintDocumentAdapter.LayoutResultCallback() {
            override fun onLayoutFailed(error: CharSequence?) = done("layout: $error")
            override fun onLayoutFinished(info: PrintDocumentInfo?, changed: Boolean) =
                page.onWrite(arrayOf(PageRange.ALL_PAGES), to, CancellationSignal(), object : PrintDocumentAdapter.WriteResultCallback() {
                    override fun onWriteFailed(error: CharSequence?) = done("write: $error")
                    override fun onWriteFinished(pages: Array<out PageRange>?) = done(null)
                })
        }, null)
    }
}
