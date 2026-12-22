import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { Gesture, GestureDetector, MouseButton, PointerType } from 'react-native-gesture-handler'
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { useWheelZoom } from './use-wheel-zoom'
import { isWeb } from '@/lib/utils'

/**
 * Keep the list's width fixed: magnify it without reflowing or remounting its rows.
 * The gestures are worklets, so the timeline keeps up with the fingers while the JS thread is busy.
 */
export function TimelineZoom({ children, onScaleChange }: {
  children: ReactNode
  /** A worklet, so that the list is scrolled in the same frame as it is scaled. */
  onScaleChange: (oldScale: number, newScale: number, focalY: number) => void
}) {
  const scale = useSharedValue(1)
  const x = useSharedValue(0)
  const startScale = useSharedValue(1)
  const startX = useSharedValue(0)
  const focalX = useSharedValue(0)
  const pointers = useSharedValue(0)
  const [zoomed, setZoomed] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const clampX = (value: number, zoom: number) => {
    'worklet'
    return Math.max(size.width * (1 - zoom), Math.min(0, value))
  }
  const changeScale = (next: number, focalX: number, focalY: number) => {
    const previous = scale.value
    const zoom = Math.max(1, Math.min(3, next))
    x.value = clampX(focalX - (focalX - x.value) * zoom / previous, zoom)
    scale.value = zoom
    onScaleChange(previous, zoom, focalY)
  }
  const ref = useWheelZoom((factor, focalX, focalY) => {
    changeScale(scale.value * factor, focalX, focalY)
    setZoomed(scale.value > 1.01)
  }, true, (dx, dy) => {
    // Vertical wheel gestures keep scrolling the list. Horizontal gestures pan
    // its magnified content, including Shift+wheel on a conventional mouse.
    if (scale.value <= 1 || !dx || Math.abs(dy) > Math.abs(dx)) return false
    x.value = clampX(x.value - dx, scale.value)
    return true
  })
  const pinch = Gesture.Pinch()
    .onStart((event) => {
      'worklet'
      startScale.value = scale.value
      focalX.value = event.focalX
      pointers.value = event.numberOfPointers
    })
    .onUpdate((event) => {
      'worklet'
      const zoom = Math.max(1, Math.min(3, startScale.value * event.scale))
      const previous = scale.value
      // The focal point moves to the finger left when the other is lifted: follow it from there.
      if (pointers.value !== event.numberOfPointers) focalX.value = event.focalX
      pointers.value = event.numberOfPointers
      x.value = clampX(event.focalX - (focalX.value - x.value) * zoom / previous, zoom)
      focalX.value = event.focalX
      scale.value = zoom
      onScaleChange(previous, zoom, event.focalY)
    })
    .onFinalize(() => {
      'worklet'
      runOnJS(setZoomed)(scale.value > 1.01)
    })
  const makePan = () => Gesture.Pan().enabled(zoomed).maxPointers(1)
    .activeOffsetX([-10, 10]).failOffsetY([-10, 10])
    .onStart(() => {
      'worklet'
      startX.value = x.value
    })
    .onUpdate((event) => {
      'worklet'
      x.value = clampX(startX.value + event.translationX, scale.value)
    })
  const touchPan = makePan().onTouchesDown((event, manager) => {
    'worklet'
    if (isWeb && event.pointerType === PointerType.MOUSE) manager.fail()
  })
  const mousePan = makePan().enabled(isWeb && zoomed).mouseButton(MouseButton.MIDDLE)
  const style = useAnimatedStyle(() => size.width && size.height ? {
    width: size.width,
    height: size.height / scale.value,
    transform: [{ translateX: x.value }, { scale: scale.value }],
    transformOrigin: 'top left',
  } : { flex: 1 })

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, touchPan, mousePan)} touchAction="pan-y" userSelect="auto" enableContextMenu>
      <View ref={ref} style={{ flex: 1, overflow: 'hidden' }} onLayout={(event) => setSize(event.nativeEvent.layout)}>
        <Animated.View style={style}>{children}</Animated.View>
      </View>
    </GestureDetector>
  )
}
