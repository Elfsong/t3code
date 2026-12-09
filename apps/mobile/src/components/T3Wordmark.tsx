import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 94.3941 / 56.96;
  return (
    <Svg
      accessibilityLabel="T4"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="15.5309 37 94.3941 56.96"
    >
      <ThemedPath
        d="M15.5309 37L57.0643 37L57.0643 48.392L15.5309 48.392ZM30.634 48.392L41.9612 48.392L41.9612 93.96L30.634 93.96ZM87.2704 37L98.5977 37L98.5977 93.96L87.2704 93.96ZM62.728 71.176L109.925 71.176L109.925 82.568L62.728 82.568ZM85.3825 37L98.5977 37L74.9992 71.176L62.728 71.176Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
