import { BrowserMultiFormatReader } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType, NotFoundException } from '@zxing/library'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CASHBACK_PRODUCT_BARCODES } from './refs/cashbackBarcodes'
import './App.css'

const RESULT_VISIBLE_MS = 1200
const DUPLICATE_GUARD_MS = 900

function normalizeBarcode(rawCode) {
  return rawCode.trim()
}

function isPermissionError(error) {
  const name = error?.name ?? ''
  return name === 'NotAllowedError' || name === 'PermissionDeniedError'
}

function App() {
  const isCameraSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

  const [cameraState, setCameraState] = useState(
    isCameraSupported ? 'preparing' : 'unsupported',
  )
  const [scanResult, setScanResult] = useState(null)
  const [isScanLocked, setIsScanLocked] = useState(false)

  const videoRef = useRef(null)
  const resetTimerRef = useRef(null)
  const lastScanRef = useRef(null)
  const isScanLockedRef = useRef(false)

  const cashbackBarcodes = useMemo(
    () => new Set(CASHBACK_PRODUCT_BARCODES.map(normalizeBarcode)),
    [],
  )

  useEffect(() => {
    isScanLockedRef.current = isScanLocked
  }, [isScanLocked])

  const onBarcodeScanned = useCallback(
    (rawCode) => {
      const normalizedCode = normalizeBarcode(rawCode ?? '')

      if (!normalizedCode || isScanLockedRef.current) {
        return
      }

      const now = Date.now()
      const lastScan = lastScanRef.current

      if (
        lastScan &&
        lastScan.code === normalizedCode &&
        now - lastScan.timestamp < DUPLICATE_GUARD_MS
      ) {
        return
      }

      lastScanRef.current = { code: normalizedCode, timestamp: now }
      setIsScanLocked(true)

      setScanResult({
        code: normalizedCode,
        isEligible: cashbackBarcodes.has(normalizedCode),
      })

      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current)
      }

      resetTimerRef.current = setTimeout(() => {
        setIsScanLocked(false)
        setScanResult(null)
      }, RESULT_VISIBLE_MS)
    },
    [cashbackBarcodes],
  )

  useEffect(() => {
    if (!isCameraSupported) {
      return
    }

    let isActive = true
    let controls
    let mediaStream

    const hints = new Map()
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
    ])

    const codeReader = new BrowserMultiFormatReader(hints)
    const videoElement = videoRef.current

    if (!videoElement) {
      return
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
        },
      })
      .then(async (stream) => {
        if (!isActive) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        mediaStream = stream
        videoElement.srcObject = stream
        await videoElement.play()

        return codeReader.decodeFromStream(stream, videoElement, (result, error) => {
          if (!isActive) {
            return
          }

          if (result) {
            setCameraState('ready')
            onBarcodeScanned(result.getText())
            return
          }

          if (!error || error instanceof NotFoundException) {
            return
          }

          if (isPermissionError(error)) {
            setCameraState('blocked')
            return
          }

          console.error('Barcode scan error:', error)
        })
      })
      .then((activeControls) => {
        if (!activeControls) {
          return
        }

        if (!isActive) {
          activeControls.stop()
          return
        }

        controls = activeControls
        setCameraState('ready')
      })
      .catch((error) => {
        if (!isActive) {
          return
        }

        if (isPermissionError(error)) {
          setCameraState('blocked')
          return
        }

        console.error('Camera init error:', error)
        setCameraState('error')
      })

    return () => {
      isActive = false

      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current)
      }

      if (controls) {
        controls.stop()
      }

      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop())
      }

      if (videoElement) {
        videoElement.srcObject = null
      }
    }
  }, [isCameraSupported, onBarcodeScanned])

  if (cameraState === 'blocked') {
    return (
      <main className="centeredContainer">
        <p className="permissionText">
          Потрібен доступ до камери для сканування штрихкоду.
        </p>
        <p className="permissionHint">
          Якщо запит не з&apos;явився, дозволь камеру в налаштуваннях браузера.
        </p>
      </main>
    )
  }

  if (cameraState === 'unsupported') {
    return (
      <main className="centeredContainer">
        <p className="permissionText">Цей браузер не підтримує доступ до камери.</p>
      </main>
    )
  }

  if (cameraState === 'error') {
    return (
      <main className="centeredContainer">
        <p className="permissionText">Не вдалося запустити камеру.</p>
        <p className="permissionHint">Перевір, чи камера не використовується іншою програмою.</p>
      </main>
    )
  }

  return (
    <main className="container">
      <video ref={videoRef} className="camera" autoPlay muted playsInline />

      <section className="overlay">
        <p className="headerText">Наведіть камеру на штрихкод</p>

        <div className="scanFrameContainer">
          <div className="scanFrame" />
        </div>

        <div
          className={[
            'resultBanner',
            scanResult
              ? scanResult.isEligible
                ? 'resultEligible'
                : 'resultNotEligible'
              : 'resultIdle',
          ].join(' ')}
        >
          {scanResult ? (
            <>
              <p className="resultTitle">
                {scanResult.isEligible
                  ? 'Є у програмі кешбеку'
                  : 'Немає у програмі кешбеку'}
              </p>
              <p className="resultCode">{scanResult.code}</p>
            </>
          ) : cameraState === 'preparing' ? (
            <p className="resultTitle">Підготовка камери...</p>
          ) : (
            <p className="resultTitle">Готово до сканування...</p>
          )}
        </div>
      </section>
    </main>
  )
}

export default App
