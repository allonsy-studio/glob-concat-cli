import globConcat from "glob-concat-cli";

export default () => globConcat(["src/*.css"], "dist/index.css");
