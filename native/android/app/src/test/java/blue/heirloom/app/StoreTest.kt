package blue.heirloom.app

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class StoreTest {
    private val blob = Base64.getEncoder().encodeToString("{\"token\":\"t\"}".toByteArray())

    @Test fun nothingStoredIsEmpty() {
        assertNull(stored(null) { error("nothing to open") })
    }

    @Test fun aBlobThatOpensIsRead() {
        assertEquals("{\"token\":\"t\"}", stored(blob) { it })
    }

    // The caller keeps the blob when this throws; treating it as empty would let the next save destroy every key.
    @Test fun aBlobThatCannotBeOpenedIsNotEmpty() {
        assertThrows(IllegalStateException::class.java) { stored(blob) { error("keystore fault") } }
        assertThrows(IllegalArgumentException::class.java) { stored("not base64!") { it } }
    }
}
